import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeReturnPath, withReturnPath } from './auth-redirect';

test('keeps a filtered map destination through the public landing and sign-in URL', () => {
  const origin = 'https://tortes.example';
  const destination = '/map?jobId=math&from=2026-11-01&to=2026-11-07&kind=planned&mapZoom=12.00';

  const landing = new URL(withReturnPath('/', destination), origin);
  const pendingReturn = landing.searchParams.get('returnTo');
  assert.equal(pendingReturn, destination);

  const safeReturn = safeReturnPath(pendingReturn, origin);
  const signIn = new URL(withReturnPath('/sign-in', safeReturn), origin);
  assert.equal(signIn.searchParams.get('returnTo'), destination);
  assert.equal(safeReturnPath(signIn.searchParams.get('returnTo'), origin), destination);
});

test('rejects external, auth-loop, and out-of-base return destinations', () => {
  const origin = 'https://tortes.example';
  assert.equal(safeReturnPath('https://other.example/map', origin), null);
  assert.equal(safeReturnPath('//other.example/map', origin), null);
  assert.equal(safeReturnPath('/sign-in?returnTo=%2Fmap', origin), null);
  assert.equal(safeReturnPath('/outside/map', origin, '/app'), null);
  assert.equal(safeReturnPath('/app/map?kind=session', origin, '/app'), '/app/map?kind=session');
});
