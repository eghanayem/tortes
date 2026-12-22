import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";

process.env.APP_ORIGIN = "http://localhost:22479";
const { default: app } = await import("./app");
const { publicOrigin } = await import("./lib/public-origin");

test("an explicit application origin is used independently of proxy request headers", () => {
  assert.equal(publicOrigin({ headers: {
    host: "127.0.0.1:8080",
    "x-forwarded-host": "forwarded.example",
  } }), "http://localhost:22479");
});

test("HTTP routes expose health while protecting account data and private feeds", async t => {
  const server = app.listen(0, "127.0.0.1");
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = `http://127.0.0.1:${address.port}`;

  await t.test("health is available without a session", async () => {
    const response = await fetch(`${origin}/api/healthz`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });

  await t.test("an anonymous tracker read or timer write is rejected before accessing records", async () => {
    const responses = await Promise.all([
      fetch(`${origin}/api/steady/state`),
      fetch(`${origin}/api/steady/timer/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: "{}",
      }),
    ]);
    for (const response of responses) {
      assert.equal(response.status, 401);
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      assert.equal(response.headers.get("referrer-policy"), "no-referrer");
      assert.deepEqual(await response.json(), { error: "Sign in to access your private records." });
    }
  });

  await t.test("calendar feeds require a well-formed bearer token", async () => {
    const response = await fetch(`${origin}/api/steady/calendar/feed?token=invalid`);
    assert.equal(response.status, 404);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.equal(await response.text(), "Feed not found");
  });
});
