import type {
  BaselineChange,
  CareStatus,
  DailyRecord,
  DailyStateKey,
  DailyStateObservation,
  FamilyNotification,
  FamilyRecordsPayload,
  LongTermTrend,
  ObservationSource,
} from "../types/family-care";
import type {
  FamilyHomeConfig,
  FamilyHomeTarget,
} from "./family-home-service";

const TOKYO_TIME_ZONE = "Asia/Tokyo" as const;
const REQUEST_TIMEOUT_MS = 5_000;
const MAX_RANGE_DAYS = 93;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

const dailyStateLabels: Record<DailyStateKey, string> = {
  meal: "食事",
  sleep: "睡眠",
  activity: "活動",
  outing: "外出",
  mood: "気分",
  physical_condition: "体調",
};

type DailyStateRow = {
  id: string;
  conversation_id: string;
  observed_at: string;
  overall_status: "normal" | "attention" | "review";
  meal_status: string;
  sleep_status: string;
  outing_status: string;
  mood_status: string;
  activity_status: string;
  physical_condition_status: string;
  ai_insight: string;
  family_summary: string;
};

type ConversationRow = {
  id: string;
  started_at: string;
  ended_at: string | null;
  summary: string;
};

type ObservationRow = {
  id: string;
  conversation_id: string | null;
  category: DailyStateKey | "speech" | "conversation_topic";
  source: ObservationSource;
  summary: string;
  observed_at: string;
};

export type FamilyRecordsRange = {
  from: string;
  to: string;
  startInclusive: string;
  endExclusive: string;
};

export class FamilyRecordsRangeError extends Error {
  constructor() {
    super("Family records date range is invalid");
    this.name = "FamilyRecordsRangeError";
  }
}

export class FamilyRecordsQueryError extends Error {
  constructor(table: string, status: number) {
    super(`Family records query failed for ${table} with HTTP ${status}`);
    this.name = "FamilyRecordsQueryError";
  }
}

function validUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function validDate(value: string) {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function shiftDate(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function dateDistance(from: string, to: string) {
  const fromTime = Date.parse(`${from}T00:00:00Z`);
  const toTime = Date.parse(`${to}T00:00:00Z`);
  return Math.floor((toTime - fromTime) / 86_400_000);
}

function tokyoDate(value: Date | string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: TOKYO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const part = (type: "year" | "month" | "day") => (
    parts.find((item) => item.type === type)?.value ?? ""
  );
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function monthRange(monthValue: string): Pick<FamilyRecordsRange, "from" | "to"> {
  const match = MONTH_PATTERN.exec(monthValue);
  if (!match) throw new FamilyRecordsRangeError();
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12) {
    throw new FamilyRecordsRangeError();
  }
  const from = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from, to: `${from.slice(0, 8)}${String(lastDay).padStart(2, "0")}` };
}

export function parseFamilyRecordsRange(
  searchParams: URLSearchParams,
  now = new Date(),
): FamilyRecordsRange {
  if (
    searchParams.getAll("month").length > 1
    || searchParams.getAll("from").length > 1
    || searchParams.getAll("to").length > 1
  ) {
    throw new FamilyRecordsRangeError();
  }

  const month = searchParams.get("month");
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  let from: string;
  let to: string;

  if (month !== null) {
    if (fromParam !== null || toParam !== null) throw new FamilyRecordsRangeError();
    ({ from, to } = monthRange(month));
  } else if (fromParam !== null || toParam !== null) {
    if (!fromParam || !toParam || !validDate(fromParam) || !validDate(toParam)) {
      throw new FamilyRecordsRangeError();
    }
    from = fromParam;
    to = toParam;
  } else {
    const today = tokyoDate(now);
    ({ from, to } = monthRange(today.slice(0, 7)));
  }

  const distance = dateDistance(from, to);
  if (distance < 0 || distance >= MAX_RANGE_DAYS) throw new FamilyRecordsRangeError();

  return {
    from,
    to,
    startInclusive: new Date(`${from}T00:00:00+09:00`).toISOString(),
    endExclusive: new Date(`${shiftDate(to, 1)}T00:00:00+09:00`).toISOString(),
  };
}

function validateConfig(config: FamilyHomeConfig) {
  if (!config.supabaseUrl || !config.supabaseSecretKey) {
    throw new FamilyRecordsQueryError("configuration", 0);
  }
  try {
    const url = new URL(config.supabaseUrl);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      throw new FamilyRecordsQueryError("configuration", 0);
    }
  } catch (error) {
    if (error instanceof FamilyRecordsQueryError) throw error;
    throw new FamilyRecordsQueryError("configuration", 0);
  }
}

function validateInputs(config: FamilyHomeConfig, scope: FamilyHomeTarget) {
  validateConfig(config);
  if (!validUuid(scope.familyId) || !validUuid(scope.personId) || !validUuid(scope.elderlyUserId)) {
    throw new FamilyRecordsQueryError("scope", 0);
  }
}

export async function resolveFamilyRecordsTarget(
  config: FamilyHomeConfig,
  familyId: string,
  personId: string,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<FamilyHomeTarget> {
  if (!validUuid(familyId) || !validUuid(personId)) {
    throw new FamilyRecordsQueryError("scope", 0);
  }
  validateConfig(config);

  const rows = await selectRows<{ elderly_user_id: unknown }>(config, "person", {
    select: "elderly_user_id",
    id: `eq.${personId}`,
    family_id: `eq.${familyId}`,
    limit: "1",
  }, options.fetchImpl ?? fetch);
  const elderlyUserId = rows[0]?.elderly_user_id;
  if (rows.length !== 1 || !validUuid(elderlyUserId)) {
    throw new FamilyRecordsQueryError("person", 404);
  }

  return { familyId, personId, elderlyUserId };
}

function serviceUrl(config: FamilyHomeConfig, table: string) {
  const baseUrl = config.supabaseUrl.endsWith("/") ? config.supabaseUrl : `${config.supabaseUrl}/`;
  return new URL(`rest/v1/${table}`, baseUrl);
}

async function selectRows<T>(
  config: FamilyHomeConfig,
  table: string,
  query: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<T[]> {
  const url = serviceUrl(config, table);
  Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, value));

  let response: Response;
  try {
    response = await fetchImpl(url, {
      cache: "no-store",
      headers: { Accept: "application/json", apikey: config.supabaseSecretKey },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new FamilyRecordsQueryError(table, 0);
  }
  if (!response.ok) throw new FamilyRecordsQueryError(table, response.status);

  try {
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) throw new FamilyRecordsQueryError(table, response.status);
    return rows as T[];
  } catch (error) {
    if (error instanceof FamilyRecordsQueryError) throw error;
    throw new FamilyRecordsQueryError(table, response.status);
  }
}

function statusForFrontend(value: DailyStateRow["overall_status"]): CareStatus {
  if (value === "review") return "urgent_review";
  return value === "attention" ? "attention" : "normal";
}

function callDuration(conversation: ConversationRow | undefined) {
  if (!conversation?.ended_at) return 0;
  const duration = Math.floor(
    (Date.parse(conversation.ended_at) - Date.parse(conversation.started_at)) / 1_000,
  );
  return Number.isFinite(duration) ? Math.max(0, duration) : 0;
}

function observationFor(
  rows: ObservationRow[],
  category: DailyStateKey,
  fallback: string,
  observedAt: string,
): DailyStateObservation | undefined {
  const matching = rows.find((row) => row.category === category && row.summary?.trim());
  if (matching) {
    return {
      label: dailyStateLabels[category],
      summary: matching.summary.trim(),
      source: matching.source === "ai_observation" ? "ai_observation" : "self_reported",
      observed_at: matching.observed_at,
    };
  }
  if (!fallback?.trim()) return undefined;
  return {
    label: dailyStateLabels[category],
    summary: fallback.trim(),
    source: category === "mood" ? "ai_observation" : "self_reported",
    observed_at: observedAt,
  };
}

function observationsForConversation(
  rows: ObservationRow[],
  conversationId: string,
) {
  return rows.filter((row) => row.conversation_id === conversationId);
}

function baselineChanges(row: DailyStateRow): BaselineChange[] {
  if (!row.ai_insight?.trim()) return [];
  const status = statusForFrontend(row.overall_status);
  return [{
    id: `${row.id}-insight`,
    category: "mood",
    summary: row.ai_insight.trim(),
    comparison_window: "この日の会話から",
    significance: status === "urgent_review" ? "review" : status === "attention" ? "attention" : "info",
  }];
}

function recordFromDailyState(
  row: DailyStateRow,
  conversations: Map<string, ConversationRow>,
  observations: ObservationRow[],
): DailyRecord {
  const conversation = conversations.get(row.conversation_id);
  const related = observationsForConversation(observations, row.conversation_id);
  const dailyState: DailyRecord["daily_state"] = {};
  const fallback: Record<DailyStateKey, string> = {
    meal: row.meal_status,
    sleep: row.sleep_status,
    outing: row.outing_status,
    mood: row.mood_status,
    activity: row.activity_status,
    physical_condition: row.physical_condition_status,
  };
  for (const category of Object.keys(dailyStateLabels) as DailyStateKey[]) {
    const value = observationFor(related, category, fallback[category] ?? "", row.observed_at);
    if (value) dailyState[category] = value;
  }
  const topics = related
    .filter((observation) => observation.category === "conversation_topic")
    .map((observation) => observation.summary.trim())
    .filter(Boolean);
  const status = statusForFrontend(row.overall_status);

  return {
    id: row.id,
    date: tokyoDate(row.observed_at),
    status,
    status_message: row.family_summary?.trim() || (status === "normal" ? "普段通りです" : "確認してほしい変化があります"),
    conversation_summary: conversation?.summary?.trim() || row.family_summary?.trim() || "会話要約はありません。",
    conversation_topics: [...new Set(topics)].slice(0, 8),
    daily_state: dailyState,
    baseline_changes: baselineChanges(row),
    last_call: conversation
      ? { called_at: conversation.started_at, duration_seconds: callDuration(conversation) }
      : null,
  };
}

function observationOnlyRecords(
  dailyStates: DailyStateRow[],
  conversations: Map<string, ConversationRow>,
  observations: ObservationRow[],
): DailyRecord[] {
  const coveredConversationIds = new Set(dailyStates.map((row) => row.conversation_id));
  const groups = new Map<string, ObservationRow[]>();
  for (const row of observations) {
    if (row.conversation_id && coveredConversationIds.has(row.conversation_id)) continue;
    const key = row.conversation_id ?? `date:${tokyoDate(row.observed_at)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  return [...groups.entries()].map(([key, rows]) => {
    const latest = rows.reduce((current, row) => (
      Date.parse(row.observed_at) > Date.parse(current.observed_at) ? row : current
    ));
    const conversation = latest.conversation_id
      ? conversations.get(latest.conversation_id)
      : undefined;
    const dailyState: DailyRecord["daily_state"] = {};
    for (const category of Object.keys(dailyStateLabels) as DailyStateKey[]) {
      const value = observationFor(rows, category, "", latest.observed_at);
      if (value) dailyState[category] = value;
    }
    const topics = rows
      .filter((row) => row.category === "conversation_topic")
      .map((row) => row.summary.trim())
      .filter(Boolean);
    return {
      id: `observation-${key}`,
      date: tokyoDate(latest.observed_at),
      status: "normal",
      status_message: "会話から共有された記録があります",
      conversation_summary: conversation?.summary?.trim() || "会話要約はありません。",
      conversation_topics: [...new Set(topics)].slice(0, 8),
      daily_state: dailyState,
      baseline_changes: [],
      last_call: conversation
        ? { called_at: conversation.started_at, duration_seconds: callDuration(conversation) }
        : null,
    };
  });
}

function trendFor(
  observations: ObservationRow[],
  category: ObservationRow["category"],
  output: Pick<LongTermTrend, "category" | "label">,
  range: FamilyRecordsRange,
): LongTermTrend {
  const matching = observations.filter((row) => row.category === category);
  const midpoint = Date.parse(range.startInclusive)
    + (Date.parse(range.endExclusive) - Date.parse(range.startInclusive)) / 2;
  const previous = matching.filter((row) => Date.parse(row.observed_at) < midpoint).length;
  const current = matching.length - previous;
  const state = matching.length < 2
    ? "insufficient"
    : current === previous
      ? "stable"
      : current > previous
        ? "increased"
        : "slightly_decreased";
  const display = state === "insufficient"
    ? "情報が不足"
    : state === "stable"
      ? "普段通り"
      : state === "increased"
        ? "記録が増加"
        : "記録が減少";
  return {
    ...output,
    state,
    display,
    note: `選択期間に${matching.length}件（前半${previous}件・後半${current}件）`,
  };
}

function periodLabel(range: FamilyRecordsRange) {
  const [fromYear, fromMonth] = range.from.split("-").map(Number);
  const [toYear, toMonth, toDay] = range.to.split("-").map(Number);
  const monthLastDay = new Date(Date.UTC(fromYear, fromMonth, 0)).getUTCDate();
  if (range.from.endsWith("-01") && fromYear === toYear && fromMonth === toMonth && toDay === monthLastDay) {
    return `${fromYear}年${fromMonth}月`;
  }
  return `${range.from.replaceAll("-", "/")}〜${range.to.replaceAll("-", "/")}`;
}

function notificationsFrom(records: DailyRecord[]): FamilyNotification[] {
  return records.slice(0, 3).map((record) => ({
    id: `notice-${record.id}`,
    level: record.status === "urgent_review" ? "review" : record.status === "attention" ? "attention" : "update",
    label: record.status === "urgent_review" ? "確認してほしい変化" : record.status === "attention" ? "気になる変化" : "この日の近況",
    message: record.baseline_changes[0]?.summary ?? record.status_message,
    created_at: record.last_call?.called_at ?? `${record.date}T00:00:00+09:00`,
  }));
}

export async function getFamilyRecords(
  config: FamilyHomeConfig,
  scope: FamilyHomeTarget,
  range: FamilyRecordsRange,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<FamilyRecordsPayload> {
  validateInputs(config, scope);
  const fetchImpl = options.fetchImpl ?? fetch;
  const commonRange = {
    and: `(observed_at.gte.${range.startInclusive},observed_at.lt.${range.endExclusive})`,
  };

  const [dailyStates, observations] = await Promise.all([
    selectRows<DailyStateRow>(config, "daily_state", {
      select: "id,conversation_id,observed_at,overall_status,meal_status,sleep_status,outing_status,mood_status,activity_status,physical_condition_status,ai_insight,family_summary",
      elderly_user_id: `eq.${scope.elderlyUserId}`,
      ...commonRange,
      order: "observed_at.desc",
      limit: "100",
    }, fetchImpl),
    selectRows<ObservationRow>(config, "observation", {
      select: "id,conversation_id,category,source,summary,observed_at",
      family_id: `eq.${scope.familyId}`,
      person_id: `eq.${scope.personId}`,
      ...commonRange,
      order: "observed_at.desc",
      limit: "500",
    }, fetchImpl),
  ]);

  const conversationIds = [...new Set([
    ...dailyStates.map((row) => row.conversation_id),
    ...observations.map((row) => row.conversation_id),
  ].filter(validUuid))];
  const conversationRows = conversationIds.length > 0
    ? await selectRows<ConversationRow>(config, "conversation", {
      select: "id,started_at,ended_at,summary",
      elderly_user_id: `eq.${scope.elderlyUserId}`,
      id: `in.(${conversationIds.join(",")})`,
      limit: "200",
    }, fetchImpl)
    : [];
  const conversations = new Map(conversationRows.map((row) => [row.id, row]));
  const records = [
    ...dailyStates.map((row) => recordFromDailyState(row, conversations, observations)),
    ...observationOnlyRecords(dailyStates, conversations, observations),
  ].sort((left, right) => {
    const leftTime = Date.parse(left.last_call?.called_at ?? `${left.date}T00:00:00+09:00`);
    const rightTime = Date.parse(right.last_call?.called_at ?? `${right.date}T00:00:00+09:00`);
    return rightTime - leftTime;
  });

  const trends: LongTermTrend[] = [
    trendFor(observations, "outing", { category: "outing", label: "外出" }, range),
    trendFor(observations, "meal", { category: "appetite", label: "食欲" }, range),
    trendFor(observations, "speech", { category: "speech", label: "発話量" }, range),
    trendFor(observations, "mood", { category: "mood", label: "気分" }, range),
  ];

  return {
    range: { from: range.from, to: range.to, time_zone: TOKYO_TIME_ZONE },
    period_label: periodLabel(range),
    records,
    trends,
    notifications: notificationsFrom(records),
  };
}
