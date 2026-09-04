import type { DemoObservation, DemoReport } from "./demo-data.js";
import {
  isDemoCallPersonId,
  type DemoCallPersonId,
} from "./demo-call-subjects.js";

export const DEMO_DAILY_STATE_KEYS = [
  "meal",
  "sleep",
  "activity",
  "outing",
  "mood",
  "physical_condition",
] as const;

export type { DemoCallPersonId } from "./demo-call-subjects.js";
export type DemoTranscriptSpeaker = "user" | "assistant";
export type DemoTranscriptTurn = {
  speaker: DemoTranscriptSpeaker;
  text: string;
};

export type DemoAnalysisRequest = {
  personId: DemoCallPersonId;
  durationSeconds: number;
  transcript: DemoTranscriptTurn[];
  startedAt?: string;
  endedAt?: string;
};

export type DemoAnalysisResponse = {
  personId: DemoCallPersonId;
  generatedAt: string;
  report: DemoReport;
};

type AnalysisDailyState = Partial<
  Record<(typeof DEMO_DAILY_STATE_KEYS)[number], Omit<DemoObservation, "label">>
>;

export type DemoAnalysisModelOutput = {
  status: DemoReport["status"];
  statusMessage: string;
  summary: string;
  insight: string;
  topics: string[];
  dailyState: AnalysisDailyState;
};

export class DemoContractError extends Error {
  constructor(readonly code: "invalid" | "too_large") {
    super(`Demo call request is ${code}`);
    this.name = "DemoContractError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length
    && actual.every((key, index) => key === expected[index]);
}

function normalizedString(value: unknown, maximumCharacters: number) {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\s+/gu, " ").trim();
  if (normalized.length === 0 || [...normalized].length > maximumCharacters) return null;
  return normalized;
}

export function parseDemoAnalysisRequest(
  value: unknown,
  maximumDurationSeconds: number,
): DemoAnalysisRequest {
  if (!isRecord(value)) {
    throw new DemoContractError("invalid");
  }
  const hasTimestamps = "startedAt" in value || "endedAt" in value;
  const expectedKeys = hasTimestamps
    ? ["personId", "durationSeconds", "transcript", "startedAt", "endedAt"]
    : ["personId", "durationSeconds", "transcript"];
  if (!hasExactKeys(value, expectedKeys)) {
    throw new DemoContractError("invalid");
  }
  if (!isDemoCallPersonId(value.personId)) throw new DemoContractError("invalid");
  if (
    !Number.isInteger(value.durationSeconds)
    || (value.durationSeconds as number) < 1
    || (value.durationSeconds as number) > maximumDurationSeconds
  ) {
    throw new DemoContractError("invalid");
  }
  if (!Array.isArray(value.transcript) || value.transcript.length < 1 || value.transcript.length > 80) {
    throw new DemoContractError("invalid");
  }

  let totalCharacters = 0;
  const transcript = value.transcript.map((turn): DemoTranscriptTurn => {
    if (!isRecord(turn) || !hasExactKeys(turn, ["speaker", "text"])) {
      throw new DemoContractError("invalid");
    }
    if (turn.speaker !== "user" && turn.speaker !== "assistant") {
      throw new DemoContractError("invalid");
    }
    const text = normalizedString(turn.text, 1_000);
    if (!text) throw new DemoContractError("invalid");
    totalCharacters += [...text].length;
    if (totalCharacters > 24_000) throw new DemoContractError("too_large");
    return { speaker: turn.speaker, text };
  });
  if (!transcript.some((turn) => turn.speaker === "user")) {
    throw new DemoContractError("invalid");
  }

  let timestamps: Pick<DemoAnalysisRequest, "startedAt" | "endedAt"> = {};
  if (hasTimestamps) {
    const startedAt = normalizedIsoDate(value.startedAt);
    const endedAt = normalizedIsoDate(value.endedAt);
    if (!startedAt || !endedAt) throw new DemoContractError("invalid");
    const elapsedSeconds = (Date.parse(endedAt) - Date.parse(startedAt)) / 1_000;
    if (
      elapsedSeconds < 0
      || elapsedSeconds > maximumDurationSeconds + 5
      || Math.abs(elapsedSeconds - (value.durationSeconds as number)) > 5
    ) {
      throw new DemoContractError("invalid");
    }
    timestamps = { startedAt, endedAt };
  }

  return {
    personId: value.personId,
    durationSeconds: value.durationSeconds as number,
    transcript,
    ...timestamps,
  };
}

function normalizedIsoDate(value: unknown) {
  if (typeof value !== "string" || value.length > 40) return null;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return null;
  return new Date(milliseconds).toISOString();
}

const observationSources = new Set<DemoObservation["source"]>([
  "self_reported",
  "ai_observation",
]);
const statuses = new Set<DemoReport["status"]>(["normal", "attention", "urgent_review"]);

export function parseDemoAnalysisModelOutput(value: unknown): DemoAnalysisModelOutput {
  if (
    !isRecord(value)
    || !hasExactKeys(value, ["status", "statusMessage", "summary", "insight", "topics", "dailyState"])
    || typeof value.status !== "string"
    || !statuses.has(value.status as DemoReport["status"])
  ) {
    throw new DemoContractError("invalid");
  }

  const statusMessage = normalizedString(value.statusMessage, 160);
  const summary = normalizedString(value.summary, 600);
  const insight = normalizedString(value.insight, 240);
  if (!statusMessage || !summary || !insight) throw new DemoContractError("invalid");

  if (!Array.isArray(value.topics) || value.topics.length > 6) {
    throw new DemoContractError("invalid");
  }
  const topics = value.topics.map((topic) => {
    const normalized = normalizedString(topic, 40);
    if (!normalized) throw new DemoContractError("invalid");
    return normalized;
  });
  if (new Set(topics).size !== topics.length) throw new DemoContractError("invalid");

  if (!isRecord(value.dailyState) || !hasExactKeys(value.dailyState, DEMO_DAILY_STATE_KEYS)) {
    throw new DemoContractError("invalid");
  }
  const dailyState: AnalysisDailyState = {};
  for (const key of DEMO_DAILY_STATE_KEYS) {
    const observation = value.dailyState[key];
    if (observation === null) continue;
    if (
      !isRecord(observation)
      || !hasExactKeys(observation, ["summary", "source"])
      || typeof observation.source !== "string"
      || !observationSources.has(observation.source as DemoObservation["source"])
    ) {
      throw new DemoContractError("invalid");
    }
    const observationSummary = normalizedString(observation.summary, 160);
    if (!observationSummary) throw new DemoContractError("invalid");
    dailyState[key] = {
      summary: observationSummary,
      source: observation.source as DemoObservation["source"],
    };
  }

  return {
    status: value.status as DemoReport["status"],
    statusMessage,
    summary,
    insight,
    topics,
    dailyState,
  };
}
