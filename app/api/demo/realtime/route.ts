import { isDemoCallPersonId } from "../../../demo/demo-call-subjects.js";
import { authorizeDemoApiRequest } from "../../../lib/demo-api-auth.js";
import {
  createDemoRealtimeCall,
  DemoRealtimeError,
  readBoundedSdp,
} from "../../../lib/demo-realtime-service.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorMessage(code: DemoRealtimeError["code"] | "person_not_available") {
  switch (code) {
    case "invalid_sdp":
      return "通話を開始できませんでした。ページを再読み込みしてお試しください。";
    case "payload_too_large":
      return "通話開始データが大きすぎます。";
    case "not_configured":
      return "音声デモの設定を確認してください。";
    case "rate_limited":
      return "ただいま混み合っています。少し待ってからお試しください。";
    case "person_not_available":
      return "この方のコールデモは現在利用できません。";
    default:
      return "通話を開始できませんでした。時間をおいてお試しください。";
  }
}
function errorResponse(status: number, code: DemoRealtimeError["code"] | "person_not_available") {
  return Response.json(
    { error: { code, message: errorMessage(code) } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const authorization = await authorizeDemoApiRequest(request);
  if (!authorization.authorized) return authorization.response;

  const url = new URL(request.url);
  const personIds = url.searchParams.getAll("personId");
  if (
    personIds.length !== 1
    || !isDemoCallPersonId(personIds[0])
  ) {
    return errorResponse(403, "person_not_available");
  }

  try {
    const result = await createDemoRealtimeCall({
      personId: personIds[0],
      sdp: await readBoundedSdp(request),
      safetyIdentifier: authorization.safetyIdentifier,
    });
    return new Response(result.answerSdp, {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/sdp",
        "X-Demo-Max-Duration-Seconds": String(result.maximumSeconds),
        "X-Demo-Conversation-Context": result.contextSource,
      },
    });
  } catch (error) {
    if (error instanceof DemoRealtimeError) {
      return errorResponse(error.status, error.code);
    }
    return errorResponse(502, "upstream_unavailable");
  }
}
