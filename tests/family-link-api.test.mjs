import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const authUserId = "00000000-0000-4000-8000-000000000020";
const familyId = "00000000-0000-4000-8000-000000000010";

async function request(body) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("family-link-test", `${Date.now()}-${Math.random()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(new Request("http://localhost/api/family/link", {
    method: "POST",
    headers: { authorization: "Bearer valid-session", "content-type": "application/json" },
    body: JSON.stringify(body),
  }), { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } }, { waitUntil() {}, passThroughOnException() {} });
}

async function deleteRequest() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("family-unlink-test", `${Date.now()}-${Math.random()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(new Request("http://localhost/api/family/link", {
    method: "DELETE",
    headers: { authorization: "Bearer valid-session" },
  }), { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } }, { waitUntil() {}, passThroughOnException() {} });
}

test("links the authenticated Google user using only a shared family id", async () => {
  const originalFetch = globalThis.fetch;
  const saved = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.example";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable";
  process.env.SUPABASE_URL = "https://data.example";
  process.env.SUPABASE_SECRET_KEY = "server-secret";
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") return Response.json({ id: authUserId });
    calls.push({ url, body: JSON.parse(String(init?.body)) });
    return Response.json([{ family_id: familyId }]);
  };
  try {
    assert.equal((await request({ family_id: familyId })).status, 204);
    assert.equal(calls[0].url.pathname, "/rest/v1/rpc/link_family_account_by_shared_id");
    assert.deepEqual(calls[0].body, { target_auth_user_id: authUserId, target_family_id: familyId });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test("migration derives one target and restricts the linking function", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20260904120000_add_shared_family_id_linking.sql", import.meta.url), "utf8");
  assert.match(sql, /target_count <> 1/);
  assert.match(sql, /on conflict \(auth_user_id\) do update/);
  assert.match(sql, /revoke execute[\s\S]*from public, anon, authenticated/i);
  assert.match(sql, /grant execute[\s\S]*to service_role/i);
});

test("unlinks only the authenticated Google user's family account", async () => {
  const originalFetch = globalThis.fetch;
  const saved = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.example";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable";
  process.env.SUPABASE_URL = "https://data.example";
  process.env.SUPABASE_SECRET_KEY = "server-secret";
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") return Response.json({ id: authUserId });
    calls.push({ url, method: init?.method });
    return new Response(null, { status: 204 });
  };
  try {
    assert.equal((await deleteRequest()).status, 204);
    assert.equal(calls[0].method, "DELETE");
    assert.equal(calls[0].url.pathname, "/rest/v1/family_account");
    assert.equal(calls[0].url.searchParams.get("auth_user_id"), `eq.${authUserId}`);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
