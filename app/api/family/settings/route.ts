import {
  FamilySettingsError,
  getFamilySettings,
  patchFamilySettings,
} from "../../../lib/family-settings-service.js";
import { authenticateSupabaseRequest } from "../../../lib/supabase-request-auth.js";
import { BoundedJsonRequestError, readBoundedJson } from "../../../lib/bounded-json-request.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REQUEST_BYTES = 8_192;

function serviceConfig() {
  return {
    supabaseUrl: process.env.SUPABASE_URL ?? "",
    supabaseSecretKey:
      process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  };
}

function message(code: string) {
  switch (code) {
    case "authentication_required":
      return "ログインが必要です。";
    case "family_account_not_found":
      return "見守り対象がまだ登録されていません。管理者へお問い合わせください。";
    case "invalid_family_settings":
      return "設定内容を確認してください。";
    case "family_settings_not_configured":
      return "設定データの接続を確認してください。";
    default:
      return "設定を処理できませんでした。時間をおいて再度お試しください。";
  }
}

function errorResponse(status: number, code: string) {
  return Response.json(
    { error: { code, message: message(code) } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

async function authenticatedUser(request: Request) {
  const auth = await authenticateSupabaseRequest(request);
  if (!auth.configured) return { response: errorResponse(503, "authentication_not_configured") };
  if (!auth.user) return { response: errorResponse(401, "authentication_required") };
  return { user: auth.user };
}

export async function GET(request: Request) {
  try {
    const auth = await authenticatedUser(request);
    if (auth.response) return auth.response;
    const payload = await getFamilySettings(serviceConfig(), auth.user.id);
    return Response.json(payload, {
      status: 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof FamilySettingsError) {
      return errorResponse(error.status, error.code);
    }
    return errorResponse(503, "family_settings_unavailable");
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await authenticatedUser(request);
    if (auth.response) return auth.response;

    const body = await readBoundedJson(request, MAX_REQUEST_BYTES);

    const payload = await patchFamilySettings(serviceConfig(), auth.user.id, body);
    return Response.json(payload, {
      status: 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof BoundedJsonRequestError) {
      return errorResponse(
        error.reason === "too_large" ? 413 : 400,
        error.reason === "too_large" ? "family_settings_payload_too_large" : "invalid_family_settings",
      );
    }
    if (error instanceof FamilySettingsError) {
      return errorResponse(error.status, error.code);
    }
    return errorResponse(503, "family_settings_unavailable");
  }
}
