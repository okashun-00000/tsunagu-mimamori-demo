import { BoundedJsonRequestError, readBoundedJson } from "../../../lib/bounded-json-request.js";
import { FamilyLinkError, linkGoogleUserToFamily, unlinkGoogleUserFromFamily } from "../../../lib/family-link-service.js";
import { authenticateSupabaseRequest } from "../../../lib/supabase-request-auth.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function error(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const auth = await authenticateSupabaseRequest(request);
    if (!auth.configured) return error(503, "authentication_not_configured", "ログイン設定を確認してください。");
    if (!auth.user) return error(401, "authentication_required", "ログインが必要です。");
    const body = await readBoundedJson(request, 4_096);
    if (!body || typeof body !== "object" || Array.isArray(body)) return error(400, "invalid_family_id", "ファミリーIDを確認してください。");
    const values = body as Record<string, unknown>;
    if (Object.keys(values).length !== 1 || typeof values.family_id !== "string") return error(400, "invalid_family_id", "ファミリーIDを確認してください。");
    await linkGoogleUserToFamily({
      supabaseUrl: process.env.SUPABASE_URL ?? "",
      supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    }, { authUserId: auth.user.id, familyId: values.family_id.trim() });
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    if (cause instanceof BoundedJsonRequestError) return error(400, "invalid_family_id", "ファミリーIDを確認してください。");
    if (cause instanceof FamilyLinkError) {
      if (cause.code === "invalid_family_id") return error(400, cause.code, "ファミリーIDを確認してください。");
      if (cause.code === "family_not_found") return error(404, cause.code, "該当する家族が見つかりません。");
      if (cause.code === "family_target_ambiguous") return error(409, cause.code, "見守り対象を1人に設定してください。");
    }
    return error(503, "family_link_unavailable", "連携できませんでした。時間をおいて再度お試しください。");
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await authenticateSupabaseRequest(request);
    if (!auth.configured) return error(503, "authentication_not_configured", "ログイン設定を確認してください。");
    if (!auth.user) return error(401, "authentication_required", "ログインが必要です。");
    await unlinkGoogleUserFromFamily({
      supabaseUrl: process.env.SUPABASE_URL ?? "",
      supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    }, { authUserId: auth.user.id });
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch {
    return error(503, "family_unlink_unavailable", "家族から退出できませんでした。時間をおいて再度お試しください。");
  }
}
