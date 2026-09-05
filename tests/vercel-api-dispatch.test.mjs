import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

import { dispatchVercelApiRequest } from "../lib/vercel-api-routing.ts";

const expectedRoutes = new Map([
  ["/api/demo/analyze", ["POST"]],
  ["/api/demo/message", ["GET", "POST"]],
  ["/api/demo/records", ["GET"]],
  ["/api/demo/realtime", ["POST"]],
  ["/api/family/conversation-context", ["GET", "POST", "DELETE"]],
  ["/api/family/home", ["GET"]],
  ["/api/family/link", ["POST", "DELETE"]],
  ["/api/family/poc-validation", ["GET"]],
  ["/api/family/profile", ["GET", "PATCH"]],
  ["/api/family/records", ["GET"]],
  ["/api/family/settings", ["GET", "PATCH"]],
  ["/api/internal/call-results", ["POST"]],
  ["/api/internal/family-care-settings", ["POST"]],
  ["/api/internal/family-context-interactions", ["POST"]],
  ["/api/internal/family-conversation-context", ["POST"]],
  ["/api/internal/family-persons", ["POST"]],
  ["/api/internal/observations", ["POST"]],
  ["/api/internal/senior-engagement-call-start", ["POST"]],
  ["/api/internal/senior-engagement-metrics", ["POST"]],
]);

test("Vercel exposes every API through one exact allowlisted dispatcher", async () => {
  const [dispatcher, vercelConfig, apiEntries] = await Promise.all([
    readFile(new URL("../api/[...].ts", import.meta.url), "utf8"),
    readFile(new URL("../vercel.json", import.meta.url), "utf8").then(JSON.parse),
    readdir(new URL("../api/", import.meta.url), { withFileTypes: true }),
  ]);

  assert.deepEqual(
    apiEntries.filter((entry) => entry.isFile()).map((entry) => entry.name).sort(),
    ["[...].ts"],
  );
  assert.equal((dispatcher.match(/\["\/api\//g) ?? []).length, expectedRoutes.size);

  for (const [path, methods] of expectedRoutes) {
    const blockStart = dispatcher.indexOf(`["${path}", new Map([`);
    assert.notEqual(blockStart, -1, `${path} must be registered`);
    const blockEnd = dispatcher.indexOf("])],", blockStart);
    assert.notEqual(blockEnd, -1, `${path} must have a closed method map`);
    const routeBlock = dispatcher.slice(blockStart, blockEnd);
    const registeredMethods = [...routeBlock.matchAll(/\["([A-Z]+)",/g)]
      .map((match) => match[1]);
    assert.deepEqual(
      registeredMethods,
      methods,
      `${path} must dispatch only its declared methods`,
    );
  }

  assert.match(dispatcher, /const routes = new Map<string, VercelApiRoute>/);
  assert.match(dispatcher, /dispatchVercelApiRequest\(routes, request\)/);
  assert.doesNotMatch(dispatcher, /searchParams|__mimoria_api_path/);
  assert.doesNotMatch(dispatcher, /eval\(|new Function|import\(request/);
  assert.deepEqual(vercelConfig.rewrites, [{
    source: "/api/:path*",
    destination: "/api/[...]",
  }]);
});

function createRoutes() {
  return new Map([
    ["/api/family/home", new Map([
      ["GET", (request) => Response.json({ path: new URL(request.url).pathname })],
    ])],
    ["/api/family/settings", new Map([
      ["GET", () => new Response("settings")],
      ["PATCH", () => new Response("updated")],
    ])],
    ["/api/internal/observations", new Map([
      ["POST", (request) => request.headers.get("authorization") === "Bearer valid-key"
        ? new Response("accepted", { status: 202 })
        : Response.json({ error: { code: "unauthorized" } }, { status: 401 })],
    ])],
  ]);
}

test("dispatcher resolves only an exact pathname and ignores routing-like query values", async () => {
  const routes = createRoutes();
  const valid = await dispatchVercelApiRequest(
    routes,
    new Request("https://mimoria.example/api/family/home?view=today"),
  );
  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), { path: "/api/family/home" });

  const spoofed = await dispatchVercelApiRequest(
    routes,
    new Request(
      "https://mimoria.example/api/not-allowed?__mimoria_api_path=family/home",
    ),
  );
  assert.equal(spoofed.status, 404);
  assert.equal(spoofed.headers.get("cache-control"), "no-store");

  for (const path of [
    "/api/family/home/",
    "/api/internal/%252e%252e/family/home",
    "/api/family/unknown",
  ]) {
    const response = await dispatchVercelApiRequest(
      routes,
      new Request(`https://mimoria.example${path}`),
    );
    assert.equal(response.status, 404, `${path} must fail closed`);
  }
});

test("dispatcher rejects undeclared and prototype-named methods with an Allow header", async () => {
  const routes = createRoutes();
  for (const method of ["POST", "CONSTRUCTOR", "TOSTRING"]) {
    const response = await dispatchVercelApiRequest(
      routes,
      new Request("https://mimoria.example/api/family/settings", { method }),
    );
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET, PATCH");
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("dispatcher preserves internal authorization headers for the selected handler", async () => {
  const routes = createRoutes();
  const unauthorized = await dispatchVercelApiRequest(
    routes,
    new Request("https://mimoria.example/api/internal/observations", {
      method: "POST",
    }),
  );
  assert.equal(unauthorized.status, 401);

  const authorized = await dispatchVercelApiRequest(
    routes,
    new Request("https://mimoria.example/api/internal/observations", {
      method: "POST",
      headers: { authorization: "Bearer valid-key" },
    }),
  );
  assert.equal(authorized.status, 202);
});
