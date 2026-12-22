import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

// Vite is installed by the web workspace, so resolve it from that package.
const webRequire = createRequire(new URL("../artifacts/steady/package.json", import.meta.url));
const configFile = fileURLToPath(new URL("../artifacts/steady/vite.config.ts", import.meta.url));

test("the local web server forwards API requests with the browser host and path", { timeout: 15_000 }, async t => {
  const { createServer: createViteServer } = await import(pathToFileURL(webRequire.resolve("vite")).href);
  const api = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ path: request.url, host: request.headers.host }));
  });
  api.listen(0, "127.0.0.1");
  t.after(() => {
    api.closeAllConnections();
    return new Promise(resolve => api.close(resolve));
  });
  await once(api, "listening");

  process.env.PORT = "22479";
  process.env.BASE_PATH = "/";
  process.env.API_PROXY_TARGET = `http://127.0.0.1:${api.address().port}`;
  delete process.env.REPL_ID;

  const cacheDir = await mkdtemp(join(tmpdir(), "tortes-vite-test-"));
  try {
    const web = await createViteServer({
      cacheDir,
      configFile,
      envFile: false,
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    });
    try {
      await web.listen();

      const host = `127.0.0.1:${web.httpServer.address().port}`;
      const path = "/api/healthz";
      const response = await fetch(`http://${host}${path}`, { signal: AbortSignal.timeout(5_000) });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { path, host });
    } finally {
      await web.close();
    }
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
});
