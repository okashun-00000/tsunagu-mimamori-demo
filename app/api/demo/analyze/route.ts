import {
  DemoContractError,
  parseDemoAnalysisRequest,
} from "../../../demo/demo-call-contract.js";
import { demoCallSubject } from "../../../demo/demo-call-subjects.js";
import {
  CallResultStoreConfigurationError,
  CallResultStoreError,
  saveCallResult,
} from "../../../lib/call-result-service.js";
import { analyzeDemoTranscript, DemoAnalysisError } from "../../../lib/demo-analysis-service.js";
import { authorizeDemoApiRequest } from "../../../lib/demo-api-auth.js";
import { demoCallMaximumSeconds } from "../../../lib/demo-realtime-service.js";
import { BoundedJsonRequestError, readBoundedJson } from "../../../lib/bounded-json-request.js";
import { CALL_RESULT_EVENT_VERSION } from "../../../types/call-result.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAXIMUM_REQUEST_BYTES = 65_536;

type AnalysisErrorCode = DemoAnalysisError["code"]
  | "invalid_request"
  | "payload_too_large"
  | "persistence_unavailable";

function errorMessage(code: AnalysisErrorCode) {
  switch (code) {
    case "invalid_request":
      return "会話記録の内容を確認してください。";
    case "payload_too_large":
      return "会話記録が大きすぎます。";
    case "not_configured":
      return "音声デモの設定を確認してください。";
    case "rate_limited":
      return "ただいま混み合っています。少し待ってからお試しください。";
    case "persistence_unavailable":
      return "会話結果をデータベースへ保存できませんでした。時間をおいてお試しください。";
    default:
      return "会話結果を作成できませんでした。時間をおいてお試しください。";
  }
}

function persistenceConfig() {
  return {
    supabaseUrl: process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    supabaseSecretKey:
      process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  };
}

async function persistDemoAnalysis(
  input: ReturnType<typeof parseDemoAnalysisRequest>,
  result: Awaited<ReturnType<typeof analyzeDemoTranscript>>,
) {
  const config = persistenceConfig();
  if (!config.supabaseUrl || !config.supabaseSecretKey) return false;

  const subject = demoCallSubject(input.personId);
  const endedAt = input.endedAt ?? result.generatedAt;
  const startedAt = input.startedAt
    ?? new Date(Date.parse(endedAt) - input.durationSeconds * 1_000).toISOString();
  const dailyState = Object.fromEntries(
    ["meal", "sleep", "outing", "mood", "activity", "physical_condition"].map((key) => [
      key,
      result.report.dailyState[key as keyof typeof result.report.dailyState]?.summary ?? null,
    ]),
  ) as Record<"meal" | "sleep" | "outing" | "mood" | "activity" | "physical_condition", string | null>;

  await saveCallResult(config, {
    event_version: CALL_RESULT_EVENT_VERSION,
    conversation_id: crypto.randomUUID(),
    family_id: subject.familyId,
    person_id: subject.personId,
    started_at: startedAt,
    ended_at: endedAt,
    summary: result.report.summary,
    overall_status: result.report.status === "urgent_review" ? "review" : result.report.status,
    daily_state: dailyState,
    ai_insight: result.report.insight,
    family_summary: result.report.statusMessage,
  });
  return true;
}
function errorResponse(status: number, code: AnalysisErrorCode) {
  return Response.json(
    { error: { code, message: errorMessage(code) } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const authorization = await authorizeDemoApiRequest(request);
  if (!authorization.authorized) return authorization.response;

  try {
    const input = parseDemoAnalysisRequest(
      await readBoundedJson(request, MAXIMUM_REQUEST_BYTES),
      demoCallMaximumSeconds(),
    );
    const result = await analyzeDemoTranscript({
      request: input,
      safetyIdentifier: authorization.safetyIdentifier,
    });
    const persisted = await persistDemoAnalysis(input, result);
    return Response.json(result, {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Demo-Result-Persisted": String(persisted),
      },
    });
  } catch (error) {
    if (error instanceof BoundedJsonRequestError) {
      return errorResponse(
        error.reason === "too_large" ? 413 : 400,
        error.reason === "too_large" ? "payload_too_large" : "invalid_request",
      );
    }
    if (error instanceof DemoContractError) {
      return errorResponse(
        error.code === "too_large" ? 413 : 400,
        error.code === "too_large" ? "payload_too_large" : "invalid_request",
      );
    }
    if (error instanceof DemoAnalysisError) {
      return errorResponse(error.status, error.code);
    }
    if (
      error instanceof CallResultStoreConfigurationError
      || error instanceof CallResultStoreError
    ) {
      return errorResponse(503, "persistence_unavailable");
    }
    return errorResponse(502, "invalid_response");
  }
}
