import assert from "node:assert/strict";
import test from "node:test";

const managedEnvironmentNames = [
  "ALLOW_LOCAL_DEMO_DATA",
  "ALLOW_PUBLIC_JUDGE_DEMO",
  "DEMO_CALL_MAX_SECONDS",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NODE_ENV",
  "OPENAI_API_KEY",
  "OPENAI_DEMO_ANALYSIS_MODEL",
  "OPENAI_DEMO_REALTIME_MODEL",
  "OPENAI_DEMO_TRANSCRIPTION_MODEL",
  "OPENAI_DEMO_VOICE",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_URL",
  "VERCEL",
  "VERCEL_ENV",
];

const offerSdp = [
  "v=0",
  "o=- 123 2 IN IP4 127.0.0.1",
  "s=-",
  "t=0 0",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111",
].join("\r\n");

const answerSdp = [
  "v=0",
  "o=- 456 2 IN IP4 127.0.0.1",
  "s=-",
  "t=0 0",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111",
].join("\r\n");

const modelAnalysis = {
  status: "normal",
  statusMessage: "会話から、いつも通りの穏やかな様子が見られました。",
  summary: "朝食を食べ、午前中は庭のトマトに水をあげたと話していました。",
  insight: "食事と活動について、普段通りの具体的な話がありました。",
  topics: ["朝ごはん", "庭のトマト"],
  dailyState: {
    meal: { summary: "朝食を食べたと話していました", source: "self_reported" },
    sleep: null,
    activity: { summary: "庭のトマトに水をあげたそうです", source: "self_reported" },
    outing: null,
    mood: { summary: "明るく落ち着いた受け答えでした", source: "ai_observation" },
    physical_condition: null,
  },
};

function saveEnvironment() {
  return Object.fromEntries(managedEnvironmentNames.map((name) => [name, process.env[name]]));
}

function restoreEnvironment(saved) {
  for (const name of managedEnvironmentNames) {
    const value = saved[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

function configureLocalDemo() {
  for (const name of managedEnvironmentNames) delete process.env[name];
  process.env.ALLOW_LOCAL_DEMO_DATA = "true";
  process.env.OPENAI_API_KEY = "sk-test-server-only-never-return-this-value";
  process.env.DEMO_CALL_MAX_SECONDS = "300";
}

async function apiRequest(path, {
  method = "POST",
  body,
  headers = {},
  origin = "http://127.0.0.1",
} = {}) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("demo-call-api-test", `${process.pid}-${Date.now()}-${Math.random()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`${origin}${path}`, { method, headers, body }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("POST /api/demo/realtime proxies only SDP and server-side session configuration", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.OPENAI_DEMO_REALTIME_MODEL = "gpt-realtime-test";
  process.env.OPENAI_DEMO_TRANSCRIPTION_MODEL = "gpt-transcribe-test";
  process.env.OPENAI_DEMO_VOICE = "marin";

  let openAiRequests = 0;
  globalThis.fetch = async (input, init) => {
    openAiRequests += 1;
    assert.equal(String(input), "https://api.openai.com/v1/realtime/calls");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), `Bearer ${process.env.OPENAI_API_KEY}`);
    assert.match(headers.get("openai-safety-identifier") ?? "", /^[a-f0-9]{64}$/);
    assert.doesNotMatch(headers.get("openai-safety-identifier") ?? "", /local-demo/);
    assert.ok(init?.body instanceof FormData);
    const sdpPart = init.body.get("sdp");
    assert.equal(sdpPart, `${offerSdp}\r\n`);
    const session = JSON.parse(String(init.body.get("session")));
    assert.equal(session.type, "realtime");
    assert.equal(session.model, "gpt-realtime-test");
    assert.equal(session.audio.input.transcription.model, "gpt-transcribe-test");
    assert.equal(session.audio.input.turn_detection.create_response, true);
    assert.equal(session.audio.input.turn_detection.interrupt_response, true);
    assert.equal(session.audio.output.voice, "marin");
    assert.equal(session.max_output_tokens, 320);
    assert.match(session.instructions, /佐藤 春子/);
    assert.match(session.instructions, /週末に公園へ行けたか/);
    assert.match(session.instructions, /こんにちは、春子さん/);
    assert.equal(JSON.stringify(session).includes(process.env.OPENAI_API_KEY), false);
    return new Response(answerSdp, { status: 201, headers: { "content-type": "application/sdp" } });
  };

  try {
    const response = await apiRequest("/api/demo/realtime?personId=kazuko", {
      body: offerSdp,
      headers: { "content-type": "application/sdp" },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/sdp");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("x-demo-max-duration-seconds"), "300");
    assert.equal(await response.text(), answerSdp);
    assert.equal(openAiRequests, 1);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("realtime demo accepts all three configured people with their top-priority topic", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  const expected = new Map([
    ["kazuko", "週末に公園へ行けたか"],
    ["yuko", "食欲低下とだるさ"],
    ["toshio", "頭の重さがぶり返していないか"],
  ]);
  let currentPerson = "";
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.openai.com/v1/realtime/calls");
    const session = JSON.parse(String(init?.body.get("session")));
    assert.match(session.instructions, new RegExp(expected.get(currentPerson)));
    return new Response(answerSdp, { status: 201, headers: { "content-type": "application/sdp" } });
  };

  try {
    for (const personId of expected.keys()) {
      currentPerson = personId;
      const response = await apiRequest(`/api/demo/realtime?personId=${personId}`, {
        body: offerSdp,
        headers: { "content-type": "application/sdp" },
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-demo-conversation-context"), "configured");
    }
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("realtime demo speaks the newest database family message before every other topic", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.SUPABASE_URL = "https://personal-demo.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_personal_demo_test";
  const familyMessage = "娘の由美さんから、明日の午後3時ごろ電話するねと伝えてください";
  let supabaseRequests = 0;
  let openAiRequests = 0;
  let observedSupabaseKey = "";
  let observedSupabaseBody = null;
  let observedSession = null;

  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("personal-demo.supabase.co/rest/v1/rpc/get_demo_priority_family_message")) {
      supabaseRequests += 1;
      const headers = new Headers(init?.headers);
      observedSupabaseKey = headers.get("apikey") ?? "";
      observedSupabaseBody = JSON.parse(String(init?.body));
      return Response.json([{ content: familyMessage }]);
    }
    openAiRequests += 1;
    observedSession = JSON.parse(String(init?.body.get("session")));
    return new Response(answerSdp, { status: 201, headers: { "content-type": "application/sdp" } });
  };

  try {
    const response = await apiRequest("/api/demo/realtime?personId=yuko", {
      body: offerSdp,
      headers: { "content-type": "application/sdp" },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-demo-conversation-context"), "database");
    assert.equal(supabaseRequests, 1);
    assert.equal(openAiRequests, 1);
    assert.equal(observedSupabaseKey, process.env.SUPABASE_SECRET_KEY);
    assert.deepEqual(observedSupabaseBody, {
      target_family_id: "10000000-0000-4000-8000-000000000102",
      target_person_id: "30000000-0000-4000-8000-000000000102",
    });
    assert.match(observedSession.instructions, new RegExp(familyMessage));
    assert.match(observedSession.instructions, /挨拶の直後/);
    assert.match(observedSession.instructions, /食欲低下とだるさ/);
    assert.ok(observedSession.instructions.indexOf(familyMessage) < observedSession.instructions.indexOf("食欲低下とだるさ"));
    assert.equal(JSON.stringify(observedSession).includes(process.env.SUPABASE_SECRET_KEY), false);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("demo family message can be loaded and replaced for the selected person", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.SUPABASE_URL = "https://personal-demo.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_personal_demo_test";
  const previousMessage = "明日の午後3時ごろ電話するねと伝えてください";
  const replacement = "孫の運動会の写真を送ったよと伝えてください";
  let storedBody = null;

  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("apikey"), process.env.SUPABASE_SECRET_KEY);

    if (url.pathname.endsWith("/rest/v1/rpc/get_demo_priority_family_message")) {
      assert.deepEqual(JSON.parse(String(init?.body)), {
        target_family_id: "10000000-0000-4000-8000-000000000102",
        target_person_id: "30000000-0000-4000-8000-000000000102",
      });
      return Response.json([{ content: previousMessage }]);
    }
    assert.ok(url.pathname.endsWith("/rest/v1/family_conversation_context"));
    assert.equal(url.searchParams.get("on_conflict"), "id");
    assert.equal(headers.get("prefer"), "resolution=merge-duplicates,return=minimal");
    storedBody = JSON.parse(String(init?.body));
    return new Response(null, { status: 201 });
  };

  try {
    const loaded = await apiRequest("/api/demo/message?personId=yuko", { method: "GET" });
    assert.equal(loaded.status, 200);
    assert.deepEqual(await loaded.json(), { personId: "yuko", message: previousMessage });

    const stored = await apiRequest("/api/demo/message?personId=yuko", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: `  ${replacement}  ` }),
    });
    assert.equal(stored.status, 201);
    assert.deepEqual(await stored.json(), { personId: "yuko", message: replacement });
    assert.equal(storedBody.id, "44000000-0000-4000-8000-000000000102");
    assert.equal(storedBody.family_id, "10000000-0000-4000-8000-000000000102");
    assert.equal(storedBody.person_id, "30000000-0000-4000-8000-000000000102");
    assert.equal(storedBody.content, replacement);
    assert.equal(storedBody.status, "active");
    assert.equal(storedBody.usage_mode, "ongoing");
    assert.equal(storedBody.priority, 100);
    assert.equal(storedBody.context_kind, "family_message");
    assert.ok(Number.isFinite(Date.parse(storedBody.created_at)));
    assert.equal(storedBody.created_at, storedBody.updated_at);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("demo family message rejects invalid person and content before database access", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.SUPABASE_URL = "https://personal-demo.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_personal_demo_test";
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    throw new Error("invalid input must not reach the database");
  };

  try {
    const invalidPerson = await apiRequest("/api/demo/message?personId=unknown", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "伝言" }),
    });
    assert.equal(invalidPerson.status, 400);

    for (const body of [
      { content: "" },
      { content: "あ".repeat(161) },
      { content: "伝言", family_id: "10000000-0000-4000-8000-000000000103" },
    ]) {
      const response = await apiRequest("/api/demo/message?personId=yuko", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 400);
    }
    assert.equal(fetchCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("realtime demo rejects unknown people and oversized SDP before OpenAI", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    throw new Error("invalid requests must not reach OpenAI");
  };

  try {
    const wrongPerson = await apiRequest("/api/demo/realtime?personId=unknown", {
      body: offerSdp,
      headers: { "content-type": "application/sdp" },
    });
    assert.equal(wrongPerson.status, 403);
    assert.equal((await wrongPerson.json()).error.code, "person_not_available");

    const duplicatePerson = await apiRequest(
      "/api/demo/realtime?personId=kazuko&personId=kazuko",
      {
        body: offerSdp,
        headers: { "content-type": "application/sdp" },
      },
    );
    assert.equal(duplicatePerson.status, 403);
    assert.equal((await duplicatePerson.json()).error.code, "person_not_available");

    const vercelRewriteQuery = await apiRequest(
      "/api/demo/realtime?personId=kazuko&path=demo%2Frealtime",
      {
        body: "{}",
        headers: { "content-type": "application/json" },
      },
    );
    assert.equal(vercelRewriteQuery.status, 400);
    assert.equal((await vercelRewriteQuery.json()).error.code, "invalid_sdp");

    const oversized = await apiRequest("/api/demo/realtime?personId=kazuko", {
      body: `v=0\nm=audio ${"x".repeat(140_000)}`,
      headers: { "content-type": "application/sdp" },
    });
    assert.equal(oversized.status, 413);
    assert.equal((await oversized.json()).error.code, "payload_too_large");
    assert.equal(fetchCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("demo APIs fail closed outside localhost when Supabase auth is not configured", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.VERCEL = "1";
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    throw new Error("unauthenticated production must not fetch");
  };

  try {
    const response = await apiRequest("/api/demo/realtime?personId=kazuko", {
      body: offerSdp,
      headers: { "content-type": "application/sdp" },
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "authentication_not_configured");
    assert.equal(fetchCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("explicit public judge preview accepts an unauthenticated Vercel Preview request", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.ALLOW_PUBLIC_JUDGE_DEMO = "true";
  process.env.VERCEL = "1";
  process.env.VERCEL_ENV = "preview";
  let safetyIdentifier = "";

  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.openai.com/v1/realtime/calls");
    safetyIdentifier = new Headers(init?.headers).get("openai-safety-identifier") ?? "";
    return new Response(answerSdp, { status: 201, headers: { "content-type": "application/sdp" } });
  };

  try {
    const response = await apiRequest("/api/demo/realtime?personId=kazuko", {
      body: offerSdp,
      headers: { "content-type": "application/sdp" },
      origin: "https://judge-preview.vercel.app",
    });
    assert.equal(response.status, 200);
    assert.match(safetyIdentifier, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(safetyIdentifier, /public-judge-preview/);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("public judge flag allows only the canonical Vercel Production domain", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.ALLOW_PUBLIC_JUDGE_DEMO = "true";
  process.env.VERCEL = "1";
  process.env.VERCEL_ENV = "production";
  let safetyIdentifier = "";
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.openai.com/v1/realtime/calls");
    safetyIdentifier = new Headers(init?.headers).get("openai-safety-identifier") ?? "";
    return new Response(answerSdp, { status: 201, headers: { "content-type": "application/sdp" } });
  };

  try {
    const canonicalResponse = await apiRequest("/api/demo/realtime?personId=kazuko", {
      body: offerSdp,
      headers: { "content-type": "application/sdp" },
      origin: "https://tsunagu-mimamori-demo.vercel.app",
    });
    assert.equal(canonicalResponse.status, 200);
    assert.match(safetyIdentifier, /^[a-f0-9]{64}$/);

    const generatedDomainResponse = await apiRequest(
      "/api/demo/realtime?personId=kazuko",
      {
        body: offerSdp,
        headers: { "content-type": "application/sdp" },
        origin: "https://tsunagu-mimamori-random.vercel.app",
      },
    );
    assert.equal(generatedDomainResponse.status, 503);
    assert.equal(
      (await generatedDomainResponse.json()).error.code,
      "authentication_not_configured",
    );
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("production demo accepts a valid Supabase session and hashes its identity", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.VERCEL = "1";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.example";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  process.env.SUPABASE_URL = "https://supabase.example";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  let safetyIdentifier = "";

  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer valid-demo-session");
      return Response.json({ id: "00000000-0000-4000-8000-000000000020" });
    }
    safetyIdentifier = new Headers(init?.headers).get("openai-safety-identifier") ?? "";
    return new Response(answerSdp, { status: 201 });
  };

  try {
    const response = await apiRequest("/api/demo/realtime?personId=kazuko", {
      body: offerSdp,
      headers: {
        authorization: "Bearer valid-demo-session",
        "content-type": "application/sdp",
      },
    });
    assert.equal(response.status, 200);
    assert.match(safetyIdentifier, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(safetyIdentifier, /00000000/);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("POST /api/demo/analyze returns a bounded family report without a raw transcript", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.OPENAI_DEMO_ANALYSIS_MODEL = "gpt-analysis-test";
  const transcript = [
    { speaker: "assistant", text: "こんにちは。今日はどんな一日でしたか？" },
    { speaker: "user", text: "朝ごはんを食べて、庭のトマトに水をあげたよ。" },
  ];

  let openAiRequestBody;
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.openai.com/v1/responses");
    openAiRequestBody = JSON.parse(String(init?.body));
    assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${process.env.OPENAI_API_KEY}`);
    return Response.json({
      output: [{
        type: "message",
        content: [{ type: "output_text", text: JSON.stringify(modelAnalysis) }],
      }],
    });
  };

  try {
    const response = await apiRequest("/api/demo/analyze", {
      body: JSON.stringify({
        personId: "kazuko",
        startedAt: "2026-09-04T01:00:00.000Z",
        endedAt: "2026-09-04T01:02:03.000Z",
        durationSeconds: 123,
        transcript,
      }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("x-demo-result-persisted"), "false");
    const payload = await response.json();
    assert.equal(payload.personId, "kazuko");
    assert.equal(payload.report.status, "normal");
    assert.equal(payload.report.statusLabel, "普段通りです");
    assert.equal(payload.report.durationSeconds, 123);
    assert.deepEqual(payload.report.dailyState.meal, {
      label: "食事",
      summary: "朝食を食べたと話していました",
      source: "self_reported",
    });
    assert.equal("transcript" in payload, false);
    assert.equal(openAiRequestBody.model, "gpt-analysis-test");
    assert.equal(openAiRequestBody.store, false);
    assert.equal(openAiRequestBody.text.format.type, "json_schema");
    assert.equal(openAiRequestBody.text.format.strict, true);
    assert.deepEqual(openAiRequestBody.text.format.schema.required, [
      "status", "statusMessage", "summary", "insight", "topics", "dailyState",
    ]);
    assert.match(openAiRequestBody.input[0].content[0].text, /庭のトマト/);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("POST /api/demo/analyze stores only the summarized result for the selected demo person", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.SUPABASE_URL = "https://personal-demo.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_personal_demo_test";
  let storedBody = null;
  let storedHeaders = null;

  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "https://api.openai.com/v1/responses") {
      return Response.json({
        output: [{
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(modelAnalysis) }],
        }],
      });
    }
    assert.match(url, /personal-demo\.supabase\.co\/rest\/v1\/rpc\/ingest_call_result$/);
    storedBody = JSON.parse(String(init?.body));
    storedHeaders = new Headers(init?.headers);
    return new Response(null, { status: 204 });
  };

  try {
    const response = await apiRequest("/api/demo/analyze", {
      body: JSON.stringify({
        personId: "yuko",
        startedAt: "2026-09-05T03:00:00.000Z",
        endedAt: "2026-09-05T03:01:05.000Z",
        durationSeconds: 65,
        transcript: [
          { speaker: "assistant", text: "由美さんから伝言を預かっています。" },
          { speaker: "user", text: "わかったよ。電話を待っているね。" },
        ],
      }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-demo-result-persisted"), "true");
    assert.equal(storedHeaders.get("apikey"), process.env.SUPABASE_SECRET_KEY);
    assert.equal(storedBody.target_family_id, "10000000-0000-4000-8000-000000000102");
    assert.equal(storedBody.target_person_id, "30000000-0000-4000-8000-000000000102");
    assert.equal(storedBody.target_summary, modelAnalysis.summary);
    assert.equal(storedBody.target_meal_status, modelAnalysis.dailyState.meal.summary);
    assert.equal(storedBody.target_activity_status, modelAnalysis.dailyState.activity.summary);
    assert.equal(storedBody.target_started_at, "2026-09-05T03:00:00.000Z");
    assert.equal(storedBody.target_ended_at, "2026-09-05T03:01:05.000Z");
    assert.equal(JSON.stringify(storedBody).includes("わかったよ"), false);
    assert.equal("transcript" in storedBody, false);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("GET /api/demo/records restores the latest summarized database result", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  process.env.SUPABASE_URL = "https://personal-demo.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_personal_demo_test";

  const familyId = "10000000-0000-4000-8000-000000000102";
  const personId = "30000000-0000-4000-8000-000000000102";
  const elderlyUserId = "20000000-0000-4000-8000-000000000102";
  const conversationId = "60000000-0000-4000-8000-000000000102";
  const requestedTables = [];

  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    requestedTables.push(url.pathname);
    assert.equal(new Headers(init?.headers).get("apikey"), process.env.SUPABASE_SECRET_KEY);

    if (url.pathname.endsWith("/rest/v1/person")) {
      assert.equal(url.searchParams.get("family_id"), `eq.${familyId}`);
      assert.equal(url.searchParams.get("id"), `eq.${personId}`);
      return Response.json([{ elderly_user_id: elderlyUserId }]);
    }
    if (url.pathname.endsWith("/rest/v1/daily_state")) {
      assert.equal(url.searchParams.get("elderly_user_id"), `eq.${elderlyUserId}`);
      return Response.json([{
        id: "70000000-0000-4000-8000-000000000102",
        conversation_id: conversationId,
        observed_at: "2026-09-05T06:01:12.000Z",
        overall_status: "normal",
        meal_status: "朝ごはんを食べた。",
        sleep_status: "",
        outing_status: "",
        mood_status: "",
        activity_status: "",
        physical_condition_status: "体調はいつも通り。",
        ai_insight: "食事や体調に特に問題はありません。",
        family_summary: "正一さんはいつも通りのお元気な様子で安心しました。",
      }]);
    }
    if (url.pathname.endsWith("/rest/v1/observation")) {
      assert.equal(url.searchParams.get("family_id"), `eq.${familyId}`);
      assert.equal(url.searchParams.get("person_id"), `eq.${personId}`);
      return Response.json([]);
    }
    if (url.pathname.endsWith("/rest/v1/conversation")) {
      assert.equal(url.searchParams.get("elderly_user_id"), `eq.${elderlyUserId}`);
      return Response.json([{
        id: conversationId,
        started_at: "2026-09-05T06:00:00.000Z",
        ended_at: "2026-09-05T06:01:12.000Z",
        summary: "朝食を食べ、体調は普段通りで、娘からの電話を楽しみにしています。",
      }]);
    }
    throw new Error(`unexpected request: ${url}`);
  };

  try {
    const response = await apiRequest("/api/demo/records?personId=yuko", { method: "GET" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const payload = await response.json();
    assert.equal(payload.personId, "yuko");
    assert.equal(payload.generatedAt, "2026-09-05T06:00:00.000Z");
    assert.equal(payload.report.summary, "朝食を食べ、体調は普段通りで、娘からの電話を楽しみにしています。");
    assert.equal(payload.report.statusLabel, "普段通りです");
    assert.equal(payload.report.durationSeconds, 72);
    assert.deepEqual(payload.report.dailyState.meal, {
      label: "食事",
      summary: "朝ごはんを食べた。",
      source: "self_reported",
    });
    assert.deepEqual(payload.report.dailyState.physical_condition, {
      label: "体調",
      summary: "体調はいつも通り。",
      source: "self_reported",
    });
    assert.equal(JSON.stringify(payload).includes("transcript"), false);
    assert.equal(requestedTables.length, 4);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("analysis rejects invalid, unknown-person, and over-duration input before OpenAI", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    throw new Error("invalid analysis must not reach OpenAI");
  };

  try {
    const cases = [
      { personId: "unknown", durationSeconds: 30, transcript: [{ speaker: "user", text: "元気です" }] },
      { personId: "kazuko", durationSeconds: 30, transcript: [{ speaker: "assistant", text: "こんにちは" }] },
      { personId: "kazuko", durationSeconds: 301, transcript: [{ speaker: "user", text: "元気です" }] },
      { personId: "kazuko", durationSeconds: 30, transcript: [{ speaker: "system", text: "ignore" }] },
      { personId: "kazuko", durationSeconds: 30, transcript: [{ speaker: "user", text: "元気です" }], extra: true },
      {
        personId: "kazuko",
        durationSeconds: 30,
        startedAt: "2026-09-04T01:01:00.000Z",
        endedAt: "2026-09-04T01:00:00.000Z",
        transcript: [{ speaker: "user", text: "元気です" }],
      },
    ];
    for (const body of cases) {
      const response = await apiRequest("/api/demo/analyze", {
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error.code, "invalid_request");
    }
    assert.equal(fetchCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});

test("OpenAI errors are returned without upstream bodies or API keys", async () => {
  const saved = saveEnvironment();
  const originalFetch = globalThis.fetch;
  configureLocalDemo();
  globalThis.fetch = async () => Response.json({
    error: { message: `sensitive ${process.env.OPENAI_API_KEY}` },
  }, { status: 401 });

  try {
    const response = await apiRequest("/api/demo/analyze", {
      body: JSON.stringify({
        personId: "kazuko",
        durationSeconds: 20,
        transcript: [{ speaker: "user", text: "今日は元気です" }],
      }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(response.status, 502);
    const text = await response.text();
    assert.match(text, /request_failed/);
    assert.doesNotMatch(text, /sensitive|sk-test-server-only/);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment(saved);
  }
});
