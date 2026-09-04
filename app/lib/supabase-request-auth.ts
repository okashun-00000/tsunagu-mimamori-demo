type SupabaseAuthUser = {
  id: string;
  email?: string;
};

export type SupabaseRequestAuth = {
  configured: boolean;
  user: SupabaseAuthUser | null;
};

function publicAuthConfig() {
  const runtimeEnvironment: Record<string, string | undefined> = process.env;
  // Server routes must prefer the runtime server variables. Build tools may
  // inline NEXT_PUBLIC values from a developer's .env.local into the server
  // bundle, which would otherwise override the deployment/test database.
  const serverUrl = (process.env.SUPABASE_URL ?? "").trim();
  const serverPublishableKey = (process.env.SUPABASE_PUBLISHABLE_KEY ?? "").trim();
  const hasCompleteServerPair = Boolean(serverUrl && serverPublishableKey);
  const rawUrl = hasCompleteServerPair
    ? serverUrl
    : (runtimeEnvironment["NEXT_PUBLIC_SUPABASE_URL"] ?? "").trim();
  const publishableKey = hasCompleteServerPair
    ? serverPublishableKey
    : (runtimeEnvironment["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] ?? "").trim();

  if (!rawUrl || !publishableKey) return null;
  try {
    const url = new URL(rawUrl);
    const localDevelopment = process.env.NODE_ENV !== "production"
      && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    if (
      (url.protocol !== "https:" && !localDevelopment)
      || url.username
      || url.password
      || url.pathname !== "/"
      || url.search
      || url.hash
    ) return null;
    return { url: url.origin, publishableKey };
  } catch {
    return null;
  }
}

function bearerToken(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  return match?.[1]?.trim() ?? "";
}

export async function authenticateSupabaseRequest(request: Request): Promise<SupabaseRequestAuth> {
  const config = publicAuthConfig();
  if (!config) return { configured: false, user: null };

  const accessToken = bearerToken(request);
  if (!accessToken) return { configured: true, user: null };

  try {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) return { configured: true, user: null };
    const user = await response.json() as Partial<SupabaseAuthUser>;
    if (typeof user.id !== "string" || !user.id) return { configured: true, user: null };

    return {
      configured: true,
      user: { id: user.id, email: typeof user.email === "string" ? user.email : undefined },
    };
  } catch {
    return { configured: true, user: null };
  }
}
