import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chromium = process.env.CHROMIUM_PATH || 'chromium';

async function readBuiltCss() {
  const assetsDir = path.join(projectDir, 'dist/public/assets');
  const cssFiles = (await readdir(assetsDir)).filter((file) => file.endsWith('.css'));
  assert.ok(cssFiles.length, 'Build output must include a CSS bundle');
  return (await Promise.all(cssFiles.map((file) => readFile(path.join(assetsDir, file), 'utf8'))).then((files) => files.join('\n')));
}

async function runInBrowser(css, reducedMotion) {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'tortes-motion-'));
  const htmlPath = path.join(tempDir, 'motion-check.html');
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>${css}</style></head>
<body>
  <main>
    <h1 class="rise">Your time, without the verdict.</h1>
    <section class="drift" aria-label="Active session preview">
      <div class="breathe" aria-hidden="true"></div>
      <p data-check="active">Organic chemistry · problem set 4</p>
    </section>
    <section role="status" aria-live="polite">
      <div class="animate-pulse" aria-hidden="true"></div>
      <p data-check="loading">Loading calendar publishing settings…</p>
    </section>
    <span class="tortes-marker tortes-marker-active" data-check="map-marker"><span>3</span></span>
  </main>
  <pre id="motion-result"></pre>
  <script>
    const styles = (selector) => {
      const element = document.querySelector(selector);
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        animationName: style.animationName,
        transitionDuration: style.transitionDuration,
        display: style.display,
        visibility: style.visibility,
        opacity: Number(style.opacity),
        hasSize: rect.width > 0 && rect.height > 0,
      };
    };
    const textVisible = (selector) => {
      const element = document.querySelector(selector);
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return Boolean(element.textContent.trim()) && style.display !== 'none'
        && style.visibility !== 'hidden' && Number(style.opacity) > 0
        && rect.width > 0 && rect.height > 0;
    };
    document.querySelector('#motion-result').textContent = JSON.stringify({
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      entrance: styles('.rise'),
      loadingPulse: styles('.animate-pulse'),
      decorativeBreathe: styles('.breathe'),
      decorativeDrift: styles('.drift'),
      mapMarker: styles('.tortes-marker-active'),
      activeTextVisible: textVisible('[data-check="active"]'),
      loadingTextVisible: textVisible('[data-check="loading"]'),
    });
  </script>
</body></html>`;

  try {
    await writeFile(htmlPath, html);
    const args = [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${path.join(tempDir, 'profile')}`,
      '--dump-dom',
    ];
    if (reducedMotion) args.push('--force-prefers-reduced-motion=reduce');
    args.push(pathToFileURL(htmlPath).href);

    const output = execFileSync(chromium, args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 10 * 1024 * 1024 });
    const resultMatch = output.match(/<pre id="motion-result">([^<]*)<\/pre>/);
    assert.ok(resultMatch, `Chromium did not return motion results:\n${output.slice(-2000)}`);
    return JSON.parse(resultMatch[1]);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

test('entrance, loading, active, and map motion respects both browser preferences', async () => {
  const [css, landing, calendarPanel] = await Promise.all([
    readBuiltCss(),
    readFile(path.join(projectDir, 'src/pages/landing.tsx'), 'utf8'),
    readFile(path.join(projectDir, 'src/components/steady/calendar-panel.tsx'), 'utf8'),
  ]);

  assert.match(landing, /Organic chemistry · problem set 4/, 'Active-session copy must remain part of the landing preview');
  assert.match(calendarPanel, /Loading calendar publishing settings…/, 'Calendar loading copy must remain available');
  assert.match(css, /\.rise(?:\s|[,{])/, 'Built styles must include the entrance motion');
  assert.match(css, /\.tortes-marker-active(?:\s|[,{])/, 'Built styles must include the active map marker');

  const standard = await runInBrowser(css, false);
  const reduced = await runInBrowser(css, true);

  assert.equal(standard.reducedMotion, false, 'First browser run must use standard motion preference');
  assert.equal(reduced.reducedMotion, true, 'Second browser run must request reduced motion');

  for (const [label, result] of [['standard', standard], ['reduced', reduced]]) {
    assert.equal(result.activeTextVisible, true, `Active-session text must be visible with ${label} motion`);
    assert.equal(result.loadingTextVisible, true, `Loading text must be visible with ${label} motion`);
    assert.equal(result.mapMarker.hasSize, true, `Map marker must remain visible with ${label} motion`);
  }

  assert.equal(standard.entrance.animationName, 'rise', 'Entrance motion should run with standard preference');
  assert.equal(standard.loadingPulse.animationName, 'pulse', 'Loading indicator motion should run with standard preference');
  assert.equal(standard.decorativeBreathe.animationName, 'breathe', 'Active indicator motion should run with standard preference');
  assert.equal(standard.decorativeDrift.animationName, 'drift', 'Decorative preview motion should run with standard preference');
  assert.notEqual(standard.mapMarker.transitionDuration, '0s', 'Map marker transitions should remain enabled with standard preference');

  for (const selector of ['entrance', 'loadingPulse', 'decorativeBreathe', 'decorativeDrift']) {
    assert.equal(reduced[selector].animationName, 'none', `${selector} animation must stop when reduced motion is requested`);
  }
  assert.ok(
    reduced.mapMarker.transitionDuration.split(',').every((duration) => Number.parseFloat(duration) <= 0.00001),
    'Map marker transitions must be reduced to a negligible duration',
  );
});
