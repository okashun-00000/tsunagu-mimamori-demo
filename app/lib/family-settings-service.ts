import type {
  FamilySettingsPayload,
  FamilySettingsPatch,
  PrivacyCategoryId,
  PrivacyCategorySetting,
  PrivacyShareLevel,
} from "../types/family-care";

const REQUEST_TIMEOUT_MS = 5_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CALL_FREQUENCIES = ["毎日", "週5回", "週3回", "週1回"] as const;
const CALL_TIME_WINDOWS = ["9:00〜11:00", "13:00〜15:00", "17:00〜19:00"] as const;
const CALL_DURATIONS = [3, 5, 10] as const;
const NO_ANSWER_ACTIONS = ["10分後に再発信", "その日は再発信しない", "家族へ近況として通知"] as const;
const SPEAKING_SPEEDS = ["slow", "normal", "fast"] as const;
const PERSONALITIES = ["family_supporter", "good_listener", "calm_male", "friendly_female"] as const;
const VOICE_GENDERS = ["female", "male"] as const;
const SHARE_LEVELS = ["family_share", "ai_only", "confirm_before_share"] as const;

const PRIVACY_CATEGORIES: ReadonlyArray<
  Omit<PrivacyCategorySetting, "share_level"> & { column: keyof FamilySettingsRow }
> = [
  {
    id: "general_health",
    label: "健康に関する一般的な話",
    description: "体調、食事、睡眠などの日常的な話",
    column: "general_health_share_level",
  },
  {
    id: "daily_life",
    label: "日常生活",
    description: "外出、家事、趣味、予定など",
    column: "daily_life_share_level",
  },
  {
    id: "personal_worries",
    label: "個人的な悩み",
    description: "本人が個人的に相談した内容",
    column: "personal_worries_share_level",
  },
  {
    id: "family_complaints",
    label: "家族への不満",
    description: "家族関係についての率直な話",
    column: "family_complaints_share_level",
  },
  {
    id: "money",
    label: "金銭について",
    description: "買い物、支払い、金銭上の相談",
    column: "money_share_level",
  },
  {
    id: "important_safety",
    label: "安全上重要な話",
    description: "転びそうになったなど、確認が必要な話",
    column: "important_safety_share_level",
  },
];

export type FamilySettingsConfig = {
  supabaseUrl: string;
  supabaseSecretKey: string;
};

export type FamilySettingsErrorCode =
  | "family_settings_not_configured"
  | "family_account_not_found"
  | "invalid_family_settings"
  | "family_settings_unavailable";

export class FamilySettingsError extends Error {
  readonly code: FamilySettingsErrorCode;
  readonly status: number;

  constructor(code: FamilySettingsErrorCode, status: number) {
    super(`Family settings failed: ${code}`);
    this.name = "FamilySettingsError";
    this.code = code;
    this.status = status;
  }
}

type FamilySettingsRow = {
  call_frequency: unknown;
  call_time_window: unknown;
  call_duration_minutes: unknown;
  no_answer_action: unknown;
  speaking_speed: unknown;
  personality: unknown;
  voice_gender: unknown;
  general_health_share_level: unknown;
  daily_life_share_level: unknown;
  personal_worries_share_level: unknown;
  family_complaints_share_level: unknown;
  money_share_level: unknown;
  important_safety_share_level: unknown;
};

function includes<T>(values: readonly T[], value: unknown): value is T {
  return values.includes(value as T);
}

function validateConfig(config: FamilySettingsConfig) {
  if (!config.supabaseUrl.trim() || !config.supabaseSecretKey.trim()) {
    throw new FamilySettingsError("family_settings_not_configured", 503);
  }
  try {
    const url = new URL(config.supabaseUrl);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      throw new Error("unsupported origin");
    }
  } catch {
    throw new FamilySettingsError("family_settings_not_configured", 503);
  }
}

function validateAuthUserId(authUserId: string) {
  if (!UUID_PATTERN.test(authUserId)) {
    throw new FamilySettingsError("family_account_not_found", 403);
  }
}

function exactObject(value: unknown, allowedKeys: readonly string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new FamilySettingsError("invalid_family_settings", 400);
  }
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !allowedKeys.includes(key))) {
    throw new FamilySettingsError("invalid_family_settings", 400);
  }
  return record;
}

function nonEmptyObject(value: unknown, allowedKeys: readonly string[]) {
  const record = exactObject(value, allowedKeys);
  if (Object.keys(record).length === 0) {
    throw new FamilySettingsError("invalid_family_settings", 400);
  }
  return record;
}

function allowedValue<T>(value: unknown, values: readonly T[]): T {
  if (!includes(values, value)) {
    throw new FamilySettingsError("invalid_family_settings", 400);
  }
  return value;
}

export function validateFamilySettingsPatch(value: unknown): FamilySettingsPatch {
  const body = nonEmptyObject(value, ["call", "ai", "privacy"]);
  const patch: FamilySettingsPatch = {};

  if ("call" in body) {
    const call = nonEmptyObject(body.call, [
      "frequency",
      "time_window",
      "duration_minutes",
      "no_answer_action",
    ]);
    patch.call = {};
    if ("frequency" in call) patch.call.frequency = allowedValue(call.frequency, CALL_FREQUENCIES);
    if ("time_window" in call) patch.call.time_window = allowedValue(call.time_window, CALL_TIME_WINDOWS);
    if ("duration_minutes" in call) patch.call.duration_minutes = allowedValue(call.duration_minutes, CALL_DURATIONS);
    if ("no_answer_action" in call) patch.call.no_answer_action = allowedValue(call.no_answer_action, NO_ANSWER_ACTIONS);
  }

  if ("ai" in body) {
    const ai = nonEmptyObject(body.ai, ["speaking_speed", "personality", "voice_gender"]);
    patch.ai = {};
    if ("speaking_speed" in ai) patch.ai.speaking_speed = allowedValue(ai.speaking_speed, SPEAKING_SPEEDS);
    if ("personality" in ai) patch.ai.personality = allowedValue(ai.personality, PERSONALITIES);
    if ("voice_gender" in ai) patch.ai.voice_gender = allowedValue(ai.voice_gender, VOICE_GENDERS);
  }

  if ("privacy" in body) {
    if (!Array.isArray(body.privacy) || body.privacy.length < 1 || body.privacy.length > PRIVACY_CATEGORIES.length) {
      throw new FamilySettingsError("invalid_family_settings", 400);
    }
    const seen = new Set<PrivacyCategoryId>();
    patch.privacy = body.privacy.map((value) => {
      const item = exactObject(value, ["id", "share_level"]);
      if (Object.keys(item).length !== 2 || !("id" in item) || !("share_level" in item)) {
        throw new FamilySettingsError("invalid_family_settings", 400);
      }
      const category = PRIVACY_CATEGORIES.find((candidate) => candidate.id === item.id);
      if (!category || seen.has(category.id)) {
        throw new FamilySettingsError("invalid_family_settings", 400);
      }
      seen.add(category.id);
      return {
        id: category.id,
        share_level: allowedValue(item.share_level, SHARE_LEVELS),
      };
    });
  }

  return patch;
}

function rpcUrl(config: FamilySettingsConfig, functionName: string) {
  const baseUrl = config.supabaseUrl.endsWith("/") ? config.supabaseUrl : `${config.supabaseUrl}/`;
  return new URL(`rest/v1/rpc/${functionName}`, baseUrl);
}

async function rpc(
  config: FamilySettingsConfig,
  functionName: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch,
) {
  validateConfig(config);
  let response: Response;
  try {
    response = await fetchImpl(rpcUrl(config, functionName), {
      method: "POST",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        apikey: config.supabaseSecretKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new FamilySettingsError("family_settings_unavailable", 503);
  }

  if (!response.ok) {
    let message = "";
    let upstreamCode = "";
    try {
      const value = await response.json() as { code?: unknown; message?: unknown };
      upstreamCode = typeof value.code === "string" ? value.code : "";
      message = typeof value.message === "string" ? value.message : "";
    } catch {
      // Upstream error bodies are intentionally not retained or exposed.
    }
    console.error("[family-settings] Supabase RPC failed", {
      functionName,
      status: response.status,
      code: upstreamCode,
      message,
    });
    if (message === "family_account_not_found") {
      throw new FamilySettingsError("family_account_not_found", 403);
    }
    if (message === "invalid_family_settings") {
      throw new FamilySettingsError("invalid_family_settings", 400);
    }
    throw new FamilySettingsError("family_settings_unavailable", 503);
  }

  try {
    return await response.json() as unknown;
  } catch {
    throw new FamilySettingsError("family_settings_unavailable", 503);
  }
}

function parseSettings(value: unknown): FamilySettingsPayload {
  if (!Array.isArray(value) || value.length !== 1 || !value[0] || typeof value[0] !== "object") {
    throw new FamilySettingsError("family_settings_unavailable", 503);
  }
  const row = value[0] as FamilySettingsRow;
  if (
    !includes(CALL_FREQUENCIES, row.call_frequency)
    || !includes(CALL_TIME_WINDOWS, row.call_time_window)
    || !includes(CALL_DURATIONS, row.call_duration_minutes)
    || !includes(NO_ANSWER_ACTIONS, row.no_answer_action)
    || !includes(SPEAKING_SPEEDS, row.speaking_speed)
    || !includes(PERSONALITIES, row.personality)
    || !includes(VOICE_GENDERS, row.voice_gender)
    || PRIVACY_CATEGORIES.some((category) => !includes(SHARE_LEVELS, row[category.column]))
  ) {
    throw new FamilySettingsError("family_settings_unavailable", 503);
  }

  return {
    call: {
      frequency: row.call_frequency,
      time_window: row.call_time_window,
      duration_minutes: row.call_duration_minutes,
      no_answer_action: row.no_answer_action,
    },
    ai: {
      speaking_speed: row.speaking_speed,
      personality: row.personality,
      voice_gender: row.voice_gender,
    },
    privacy: PRIVACY_CATEGORIES.map((category) => ({
      id: category.id,
      label: category.label,
      description: category.description,
      share_level: row[category.column] as PrivacyShareLevel,
    })),
  };
}

function updateRpcBody(authUserId: string, patch: FamilySettingsPatch) {
  const privacy = new Map(patch.privacy?.map((item) => [item.id, item.share_level]));
  return {
    target_auth_user_id: authUserId,
    target_call_frequency: patch.call?.frequency ?? null,
    target_call_time_window: patch.call?.time_window ?? null,
    target_call_duration_minutes: patch.call?.duration_minutes ?? null,
    target_no_answer_action: patch.call?.no_answer_action ?? null,
    target_speaking_speed: patch.ai?.speaking_speed ?? null,
    target_personality: patch.ai?.personality ?? null,
    target_voice_gender: patch.ai?.voice_gender ?? null,
    target_general_health_share_level: privacy.get("general_health") ?? null,
    target_daily_life_share_level: privacy.get("daily_life") ?? null,
    target_personal_worries_share_level: privacy.get("personal_worries") ?? null,
    target_family_complaints_share_level: privacy.get("family_complaints") ?? null,
    target_money_share_level: privacy.get("money") ?? null,
    target_important_safety_share_level: privacy.get("important_safety") ?? null,
  };
}

export async function getFamilySettings(
  config: FamilySettingsConfig,
  authUserId: string,
  options: { fetchImpl?: typeof fetch } = {},
) {
  validateAuthUserId(authUserId);
  return parseSettings(await rpc(
    config,
    "read_family_settings",
    { target_auth_user_id: authUserId },
    options.fetchImpl ?? fetch,
  ));
}

export async function patchFamilySettings(
  config: FamilySettingsConfig,
  authUserId: string,
  value: unknown,
  options: { fetchImpl?: typeof fetch } = {},
) {
  validateAuthUserId(authUserId);
  const patch = validateFamilySettingsPatch(value);
  return parseSettings(await rpc(
    config,
    "update_family_settings",
    updateRpcBody(authUserId, patch),
    options.fetchImpl ?? fetch,
  ));
}
