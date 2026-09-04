const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class FamilyLinkError extends Error {
  constructor(readonly code: "invalid_family_id" | "family_not_found" | "family_target_ambiguous" | "unavailable") {
    super(code);
  }
}

export async function linkGoogleUserToFamily(
  config: { supabaseUrl: string; supabaseSecretKey: string },
  input: { authUserId: string; familyId: string },
): Promise<void> {
  if (!UUID.test(input.familyId)) throw new FamilyLinkError("invalid_family_id");
  if (!config.supabaseUrl || !config.supabaseSecretKey) throw new FamilyLinkError("unavailable");
  const base = config.supabaseUrl.endsWith("/") ? config.supabaseUrl : `${config.supabaseUrl}/`;
  let response: Response;
  try {
    response = await fetch(new URL("rest/v1/rpc/link_family_account_by_shared_id", base), {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${config.supabaseSecretKey}`,
        "Content-Type": "application/json",
        apikey: config.supabaseSecretKey,
      },
      body: JSON.stringify({
        target_auth_user_id: input.authUserId,
        target_family_id: input.familyId,
      }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new FamilyLinkError("unavailable");
  }
  if (response.ok) return;
  const message = await response.text();
  if (message.includes("family_target_ambiguous")) throw new FamilyLinkError("family_target_ambiguous");
  if (message.includes("shared_family_not_found")) throw new FamilyLinkError("family_not_found");
  throw new FamilyLinkError("unavailable");
}

export async function unlinkGoogleUserFromFamily(
  config: { supabaseUrl: string; supabaseSecretKey: string },
  input: { authUserId: string },
): Promise<void> {
  if (!UUID.test(input.authUserId) || !config.supabaseUrl || !config.supabaseSecretKey) {
    throw new FamilyLinkError("unavailable");
  }
  const base = config.supabaseUrl.endsWith("/") ? config.supabaseUrl : `${config.supabaseUrl}/`;
  let response: Response;
  try {
    const url = new URL("rest/v1/family_account", base);
    url.searchParams.set("auth_user_id", `eq.${input.authUserId}`);
    response = await fetch(url, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${config.supabaseSecretKey}`,
        apikey: config.supabaseSecretKey,
        Prefer: "return=minimal",
      },
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new FamilyLinkError("unavailable");
  }
  if (!response.ok) throw new FamilyLinkError("unavailable");
}
