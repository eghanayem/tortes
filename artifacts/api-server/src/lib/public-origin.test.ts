import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAppOrigin, publicOrigin } from "./public-origin";
import { privateRequestAllowed } from "./request-policy";

test("local HTTP requests use the exact web origin, including its port", () => {
  const expectedOrigin = parseAppOrigin("http://localhost:22479");
  const request = { expectedOrigin, site: "same-origin", method: "POST", path: "/timer/start" };

  assert.equal(privateRequestAllowed({ ...request, origin: "http://localhost:22479" }), true);
  assert.equal(privateRequestAllowed({ ...request, origin: "http://127.0.0.1:22479" }), false);
  assert.equal(privateRequestAllowed({ ...request, origin: "http://localhost:8080" }), false);
});

test("application origin only accepts a canonical HTTP or HTTPS origin", () => {
  assert.equal(parseAppOrigin("https://tortes.example"), "https://tortes.example");
  for (const value of [
    "", "localhost:22479", "file:///tmp/tortes", "https://tortes.example/",
    "https://tortes.example/app", "https://tortes.example?query=1",
    "https://tortes.example#fragment", "https://user:password@tortes.example",
  ]) {
    assert.throws(() => parseAppOrigin(value), /APP_ORIGIN/, value);
  }
});

test("the managed-host fallback uses the forwarded host and HTTPS", () => {
  assert.equal(publicOrigin({ headers: {
    host: "internal.example:8080",
    "x-forwarded-host": "tortes.example, edge.example",
  } }), "https://tortes.example");
  assert.equal(publicOrigin({ headers: { host: "preview.example" } }), "https://preview.example");
  assert.throws(() => publicOrigin({ headers: { host: "invalid.example/path" } }), /Invalid application host/);
});
