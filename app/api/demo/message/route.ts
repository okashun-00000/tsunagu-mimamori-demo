import { isDemoCallPersonId } from "../../../demo/demo-call-subjects.js";
import { BoundedJsonRequestError, readBoundedJson } from "../../../lib/bounded-json-request.js";
import { authorizeDemoApiRequest } from "../../../lib/demo-api-auth.js";
import {
  DemoFamilyMessageError,
  getDemoFamilyMessage,
  saveDemoFamilyMessage,
} from "../../../lib/demo-family-message-service.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAXIMUM_REQUEST_BYTES = 4_096;

function serviceConfig() {
  return {
    supabaseUrl: process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    supabaseSecretKey:
      process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  };
}

function errorResponse(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function requestedPerson(request: Request) {
  const values = new URL(request.url).searchParams.getAll("personId");
  return values.length === 1 && isDemoCallPersonId(values[0]) ? values[0] : null;
}

function contentFromBody(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const body = value as Record<string, unknown>;
  return Object.keys(body).length === 1 && "content" in body ? body.content : undefined;
}

function serviceError(error: unknown) {
  if (error instanceof DemoFamilyMessageError && error.code === "invalid_content") {
    return errorResponse(400, "invalid_content", "1〜160文字で入力してください。");
  }
  if (error instanceof DemoFamilyMessageError && error.code === "not_configured") {
    return errorResponse(503, "not_configured", "データベースの設定を確認してください。");
  }
  return errorResponse(
    503,
    "message_unavailable",
    "MIMORIAへの伝言を保存できませんでした。時間をおいてお試しください。",
  );
}

export async function GET(request: Request) {
  const authorization = await authorizeDemoApiRequest(request);
  if (!authorization.authorized) return authorization.response;
  const personId = requestedPerson(request);
  if (!personId) {
    return errorResponse(400, "invalid_request", "表示するご家族を確認してください。");
  }

  try {
    const message = await getDemoFamilyMessage(serviceConfig(), personId);
    return Response.json(
      { personId, message },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return serviceError(error);
  }
}

export async function POST(request: Request) {
  const authorization = await authorizeDemoApiRequest(request);
  if (!authorization.authorized) return authorization.response;
  const personId = requestedPerson(request);
  if (!personId) {
    return errorResponse(400, "invalid_request", "表示するご家族を確認してください。");
  }

  try {
    const body = await readBoundedJson(request, MAXIMUM_REQUEST_BYTES);
    const content = contentFromBody(body);
    if (content === undefined) {
      return errorResponse(400, "invalid_content", "1〜160文字で入力してください。");
    }
    const message = await saveDemoFamilyMessage(serviceConfig(), personId, content);
    return Response.json(
      { personId, message },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof BoundedJsonRequestError) {
      return errorResponse(
        error.reason === "too_large" ? 413 : 400,
        error.reason === "too_large" ? "payload_too_large" : "invalid_content",
        error.reason === "too_large" ? "入力内容が大きすぎます。" : "1〜160文字で入力してください。",
      );
    }
    return serviceError(error);
  }
}
