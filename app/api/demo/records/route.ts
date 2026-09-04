import { demoCallSubject, isDemoCallPersonId } from "../../../demo/demo-call-subjects.js";
import type { DemoReport } from "../../../demo/demo-data.js";
import {
  FamilyRecordsQueryError,
  getFamilyRecords,
  parseFamilyRecordsRange,
  resolveFamilyRecordsTarget,
} from "../../../lib/family-records-service.js";
import { authorizeDemoApiRequest } from "../../../lib/demo-api-auth.js";
import type { CareStatus, DailyRecord } from "../../../types/family-care.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<CareStatus, string> = {
  normal: "普段通りです",
  attention: "少し気になる変化",
  urgent_review: "確認推奨",
};

function errorResponse(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function serviceConfig() {
  return {
    supabaseUrl: process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    supabaseSecretKey:
      process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  };
}

function reportFromRecord(record: DailyRecord): DemoReport {
  const dailyState = Object.fromEntries(
    Object.entries(record.daily_state).map(([key, observation]) => [
      key,
      observation
        ? {
            label: observation.label,
            summary: observation.summary,
            source: observation.source,
          }
        : null,
    ]),
  ) as DemoReport["dailyState"];

  return {
    status: record.status,
    statusLabel: STATUS_LABELS[record.status],
    statusMessage: record.status_message,
    summary: record.conversation_summary,
    insight: record.baseline_changes[0]?.summary ?? record.status_message,
    topics: record.conversation_topics,
    dailyState,
    durationSeconds: record.last_call?.duration_seconds ?? 0,
  };
}

export async function GET(request: Request) {
  const authorization = await authorizeDemoApiRequest(request);
  if (!authorization.authorized) return authorization.response;

  const url = new URL(request.url);
  if (
    url.searchParams.getAll("personId").length !== 1
    || [...url.searchParams.keys()].some((key) => key !== "personId")
  ) {
    return errorResponse(400, "invalid_request", "表示するご家族を確認してください。");
  }
  const personId = url.searchParams.get("personId");
  if (!isDemoCallPersonId(personId)) {
    return errorResponse(400, "invalid_request", "表示するご家族を確認してください。");
  }

  try {
    const config = serviceConfig();
    const subject = demoCallSubject(personId);
    const target = await resolveFamilyRecordsTarget(
      config,
      subject.familyId,
      subject.personId,
    );
    const records = await getFamilyRecords(
      config,
      target,
      parseFamilyRecordsRange(new URLSearchParams()),
    );
    const latest = records.records[0];

    return Response.json({
      personId,
      generatedAt: latest?.last_call?.called_at ?? null,
      report: latest ? reportFromRecord(latest) : null,
    }, {
      status: 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof FamilyRecordsQueryError) {
      return errorResponse(
        503,
        "records_unavailable",
        "データベースの記録を取得できませんでした。時間をおいてお試しください。",
      );
    }
    return errorResponse(
      503,
      "records_unavailable",
      "データベースの記録を取得できませんでした。時間をおいてお試しください。",
    );
  }
}
