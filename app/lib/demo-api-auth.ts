import { authenticateSupabaseRequest } from "./supabase-request-auth.js";

export type DemoApiAuthorization =
  | { authorized: true; safetyIdentifier: string }
  | { authorized: false; response: Response };

function errorResponse(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function isExplicitLocalDemo(request: Request) {
  if (
    process.env.ALLOW_LOCAL_DEMO_DATA !== "true"
    || Boolean(process.env.VERCEL)
  ) return false;

  const url = new URL(request.url);
  return (url.protocol === "http:" || url.protocol === "https:")
    && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}

function isExplicitPublicJudgeDeployment(request: Request) {
  if (
    process.env.ALLOW_PUBLIC_JUDGE_DEMO !== "true"
    || !process.env.VERCEL
  ) return false;

  const url = new URL(request.url);
  if (url.protocol !== "https:") return false;
  if (process.env.VERCEL_ENV === "preview") {
    return url.hostname.endsWith(".vercel.app");
  }
  return process.env.VERCEL_ENV === "production"
    && url.hostname === "tsunagu-mimamori-demo.vercel.app";
}

async function hashSafetyIdentifier(principal: string) {
  const bytes = new TextEncoder().encode(`mimoria-judge-demo:${principal}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function authorizeDemoApiRequest(request: Request): Promise<DemoApiAuthorization> {
  const auth = await authenticateSupabaseRequest(request);
  if (auth.user) {
    return {
      authorized: true,
      safetyIdentifier: await hashSafetyIdentifier(auth.user.id),
    };
  }

  const hasAuthorization = request.headers.has("authorization");
  const unauthenticatedPrincipal = isExplicitLocalDemo(request)
    ? "local-demo"
    : isExplicitPublicJudgeDeployment(request)
      ? `public-judge-${process.env.VERCEL_ENV}`
      : null;
  if (!hasAuthorization && unauthenticatedPrincipal) {
    return {
      authorized: true,
      safetyIdentifier: await hashSafetyIdentifier(unauthenticatedPrincipal),
    };
  }

  if (auth.configured) {
    return {
      authorized: false,
      response: errorResponse(401, "authentication_required", "ログインが必要です。"),
    };
  }

  return {
    authorized: false,
    response: errorResponse(
      503,
      "authentication_not_configured",
      "ログイン設定を確認してください。",
    ),
  };
}
