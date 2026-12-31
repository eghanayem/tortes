// Import only the local font binaries, never scripts or CSS from the mirrored site.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.argv[2]) throw new Error('Pass the path to the Grok clone folder');
const site = resolve(process.argv[2], 'site', 'grok-marketing-site', '_next', 'static', 'media');
const files = await readdir(site);
const output = fileURLToPath(new URL('../src/local-fonts/', import.meta.url));
await mkdir(output, { recursive: true });
for (const [prefix, name] of [['XVF_Variable', 'xVf'], ['GeistMono_Variable', 'GeistMono']]) {
  const file = files.find(f => f.startsWith(prefix) && f.endsWith('.woff2'));
  if (!file) throw new Error('No ' + prefix + ' font in ' + site);
  const bytes = await readFile(join(site, file));
  if (bytes.toString('ascii', 0, 4) !== 'wOF2') throw new Error('Expected WOFF2');
  await writeFile(join(output, name + '.woff2'), bytes);
}
const css = await readFile(new URL('./reference-type.css', import.meta.url), 'utf8');
await writeFile(join(output, 'fonts.css'), css);
