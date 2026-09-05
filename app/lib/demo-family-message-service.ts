import {
  demoCallSubject,
  type DemoCallPersonId,
} from "../demo/demo-call-subjects.js";

const REQUEST_TIMEOUT_MS = 5_000;
export const DEMO_FAMILY_MESSAGE_MAX_LENGTH = 160;

const MESSAGE_IDS: Readonly<Record<DemoCallPersonId, string>> = {
  kazuko: "44000000-0000-4000-8000-000000000101",
  yuko: "44000000-0000-4000-8000-000000000102",
  toshio: "44000000-0000-4000-8000-000000000103",
};

export type DemoFamilyMessageConfig = {
  supabaseUrl: string;
  supabaseSecretKey: string;
};

export class DemoFamilyMessageError extends Error {
  constructor(readonly code: "not_configured" | "invalid_content" | "unavailable") {
    super(`Demo family message failed: ${code}`);
    this.name = "DemoFamilyMessageError";
  }
}

function validateConfig(config: DemoFamilyMessageConfig) {
  if (!config.supabaseUrl.trim() || !config.supabaseSecretKey.trim()) {
    throw new DemoFamilyMessageError("not_configured");
  }
  try {
    const url = new URL(config.supabaseUrl);
    if (
      (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1")
      || url.username
      || url.password
    ) {
      throw new DemoFamilyMessageError("not_configured");
    }
  } catch (error) {
    if (error instanceof DemoFamilyMessageError) throw error;
    throw new DemoFamilyMessageError("not_configured");
  }
}

function serviceUrl(config: DemoFamilyMessageConfig, path: string) {
  const baseUrl = config.supabaseUrl.endsWith("/")
    ? config.supabaseUrl
    : `${config.supabaseUrl}/`;
  return new URL(path, baseUrl);
}

function serviceHeaders(config: DemoFamilyMessageConfig, prefer?: string) {
  return {
    Accept: "application/json",
    apikey: config.supabaseSecretKey,
    "Content-Type": "application/json",
    ...(prefer ? { Prefer: prefer } : {}),
  };
}

export function normalizeDemoFamilyMessage(value: unknown) {
  if (typeof value !== "string") {
    throw new DemoFamilyMessageError("invalid_content");
  }
  const content = value.replace(/\s+/gu, " ").trim();
  if (!content || [...content].length > DEMO_FAMILY_MESSAGE_MAX_LENGTH) {
    throw new DemoFamilyMessageError("invalid_content");
  }
  return content;
}

export async function getDemoFamilyMessage(
  config: DemoFamilyMessageConfig,
  personId: DemoCallPersonId,
  options: { fetchImpl?: typeof fetch } = {},
) {
  validateConfig(config);
  const subject = demoCallSubject(personId);
  let response: Response;
  try {
    response = await (options.fetchImpl ?? fetch)(
      serviceUrl(config, "rest/v1/rpc/get_demo_priority_family_message"),
      {
        method: "POST",
        cache: "no-store",
        headers: serviceHeaders(config),
        body: JSON.stringify({
          target_family_id: subject.familyId,
          target_person_id: subject.personId,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
  } catch {
    throw new DemoFamilyMessageError("unavailable");
  }
  if (!response.ok) throw new DemoFamilyMessageError("unavailable");

  try {
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) throw new DemoFamilyMessageError("unavailable");
    if (rows.length === 0) return null;
    return normalizeDemoFamilyMessage((rows[0] as { content?: unknown }).content);
  } catch (error) {
    if (error instanceof DemoFamilyMessageError) throw error;
    throw new DemoFamilyMessageError("unavailable");
  }
}

export async function saveDemoFamilyMessage(
  config: DemoFamilyMessageConfig,
  personId: DemoCallPersonId,
  value: unknown,
  options: { fetchImpl?: typeof fetch; now?: Date } = {},
) {
  validateConfig(config);
  const content = normalizeDemoFamilyMessage(value);
  const subject = demoCallSubject(personId);
  const savedAt = (options.now ?? new Date()).toISOString();
  const url = serviceUrl(config, "rest/v1/family_conversation_context");
  url.searchParams.set("on_conflict", "id");

  let response: Response;
  try {
    response = await (options.fetchImpl ?? fetch)(url, {
      method: "POST",
      cache: "no-store",
      headers: serviceHeaders(config, "resolution=merge-duplicates,return=minimal"),
      body: JSON.stringify({
        id: MESSAGE_IDS[personId],
        family_id: subject.familyId,
        person_id: subject.personId,
        content,
        status: "active",
        usage_mode: "ongoing",
        priority: 100,
        context_kind: "family_message",
        expires_at: null,
        last_discussed_at: null,
        created_at: savedAt,
        updated_at: savedAt,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new DemoFamilyMessageError("unavailable");
  }
  if (!response.ok) throw new DemoFamilyMessageError("unavailable");
  return content;
}
