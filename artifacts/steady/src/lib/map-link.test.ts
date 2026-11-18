import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyMapLink } from './map-link';

function createNotify() {
  const calls: Array<{ kind: 'ok' | 'fail'; title: string; description?: string }> = [];
  return {
    calls,
    ok: (title: string, description?: string) => calls.push({ kind: 'ok', title, description }),
    fail: (error: unknown, title?: string) => calls.push({
      kind: 'fail',
      title: title ?? 'That did not save',
      description: error instanceof Error ? error.message : String(error),
    }),
  };
}

test('copies the exact current map URL with active filters and reports success', async () => {
  const currentUrl = new URL('https://tortes.example/map?jobId=math&from=2026-11-01&to=2026-11-07&kind=session&mapLat=41.88&mapLng=-87.63&mapZoom=12&place=41.88%2C-87.63').href;
  const copied: string[] = [];
  const notify = createNotify();

  await copyMapLink(currentUrl, async (value) => { copied.push(value); }, notify);

  assert.deepEqual(copied, [currentUrl]);
  const copiedUrl = new URL(copied[0]!);
  assert.equal(copiedUrl.searchParams.get('jobId'), 'math');
  assert.equal(copiedUrl.searchParams.get('from'), '2026-11-01');
  assert.equal(copiedUrl.searchParams.get('to'), '2026-11-07');
  assert.equal(copiedUrl.searchParams.get('kind'), 'session');
  assert.equal(copiedUrl.searchParams.get('place'), '41.88,-87.63');
  assert.deepEqual(notify.calls, [{
    kind: 'ok',
    title: 'Map link copied',
    description: 'The current map view is ready to share.',
  }]);
});

test('reports a clear message when clipboard access is rejected', async () => {
  const notify = createNotify();

  await copyMapLink('https://tortes.example/map?kind=planned', async () => {
    throw new DOMException('Permission denied', 'NotAllowedError');
  }, notify);

  assert.deepEqual(notify.calls, [{
    kind: 'fail',
    title: 'Could not copy map link',
    description: 'Your browser did not allow clipboard access. Check browser permissions and try again.',
  }]);
});
