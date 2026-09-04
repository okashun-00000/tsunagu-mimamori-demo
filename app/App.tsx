"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { FamilyConversationContextCard } from "./components/family/FamilyConversationContextCard";
import { FamilyBottomNavigation, FamilyHeader } from "./components/family/FamilyChrome";
import { getSupabaseBrowserClient } from "./lib/supabase-browser";
import type {
  CareStatus,
  DailyStateKey,
  DailyStateObservation,
  FamilyHomePayload,
  ObservationSource,
} from "./types/family-care";

const statusContent: Record<CareStatus, { label: string; eyebrow: string }> = {
  normal: { label: "普段通りです", eyebrow: "今日の様子" },
  attention: { label: "少し気になる変化", eyebrow: "今日の様子" },
  urgent_review: { label: "確認推奨", eyebrow: "今日の様子" },
};

const sourceLabels: Record<ObservationSource, string> = {
  self_reported: "本人の会話より",
  ai_observation: "AIによる観察",
};

const FAMILY_HOME_REFRESH_INTERVAL_MS = 5_000;

type FamilyHomeLoadState =
  | "loading"
  | "ready"
  | "unassigned"
  | "authentication_required"
  | "unavailable";

async function familyHomeErrorCode(response: Response) {
  try {
    const value = await response.json() as { error?: { code?: unknown } };
    return typeof value.error?.code === "string" ? value.error.code : "";
  } catch {
    return "";
  }
}

function formatCallDateTime(value: string) {
  const date = new Date(value);
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Tokyo",
  }).format(date);
}

function isFamilyHomePayload(value: unknown): value is FamilyHomePayload {
  if (!value || typeof value !== "object") return false;
  const payload = value as Partial<FamilyHomePayload>;
  return (
    (payload.status === "normal" || payload.status === "attention" || payload.status === "urgent_review")
    && typeof payload.status_message === "string"
    && typeof payload.ai_insight === "string"
    && typeof payload.conversation_summary === "string"
    && !!payload.daily_state
    && typeof payload.care_recipient?.display_name === "string"
  );
}

function HighlightIcon({ itemKey }: { itemKey: DailyStateKey }) {
  return (
    <span className={`highlight-icon highlight-icon-${itemKey}`} aria-hidden="true">
      {itemKey === "meal" ? <><i className="meal-fork" /><i className="meal-knife" /></> : null}
      {itemKey === "outing" ? <><i className="walk-head" /><i className="walk-body" /><i className="walk-arm-left" /><i className="walk-arm-right" /><i className="walk-leg-left" /><i className="walk-leg-right" /></> : null}
      {itemKey === "mood" ? "♥" : null}
      {itemKey === "activity" ? "●" : null}
      {itemKey === "physical_condition" ? "✚" : null}
    </span>
  );
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}分${rest}秒`;
}

function StatusFace({ status }: { status: CareStatus }) {
  return (
    <span className={`status-face status-${status}`} aria-hidden="true">
      <i className="status-eye status-eye-left" />
      <i className="status-eye status-eye-right" />
      <i className="status-mouth" />
    </span>
  );
}

function HighlightRow({
  itemKey,
  observation,
}: {
  itemKey: DailyStateKey;
  observation: DailyStateObservation;
}) {
  return (
    <article className="highlight-row">
      <HighlightIcon itemKey={itemKey} />
      <div className="highlight-copy">
        <div className="highlight-heading">
          <h3>{observation.label}</h3>
          <span className={`source-tag source-${observation.source}`}>
            {sourceLabels[observation.source]}
          </span>
        </div>
        <p>{observation.summary}</p>
      </div>
      <span className="row-arrow" aria-hidden="true">›</span>
    </article>
  );
}

export default function App() {
  const [report, setReport] = useState<FamilyHomePayload | null>(null);
  const [loadState, setLoadState] = useState<FamilyHomeLoadState>("loading");
  const [retryNonce, setRetryNonce] = useState(0);
  const [familyId, setFamilyId] = useState("");
  const [linkingFamily, setLinkingFamily] = useState(false);
  const [familyLinkError, setFamilyLinkError] = useState("");
  const activeAuthUserId = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const supabase = getSupabaseBrowserClient();

    async function loadFamilyHome() {
      let requestedAuthUserId: string | null = null;
      try {
        const { data: sessionData } = supabase
          ? await supabase.auth.getSession()
          : { data: { session: null } };
        const session = sessionData.session;
        const authUserId = session?.user.id ?? null;
        requestedAuthUserId = authUserId;
        if (!authUserId || !session?.access_token) {
          activeAuthUserId.current = null;
          setReport(null);
          setLoadState("authentication_required");
          return;
        }
        if (activeAuthUserId.current !== authUserId) {
          activeAuthUserId.current = authUserId;
          setReport(null);
          setLoadState("loading");
        }

        const headers = new Headers({ Accept: "application/json" });
        headers.set("Authorization", `Bearer ${session.access_token}`);
        const response = await fetch("/api/family/home", {
          cache: "no-store",
          headers,
          signal: controller.signal,
        });
        if (!response.ok) {
          const code = await familyHomeErrorCode(response);
          if (activeAuthUserId.current !== authUserId) return;
          setReport(null);
          if (
            response.status === 403
            && (code === "family_account_not_found" || code === "family_home_target_not_found")
          ) {
            setLoadState("unassigned");
          } else if (response.status === 401) {
            setLoadState("authentication_required");
          } else {
            setLoadState("unavailable");
          }
          return;
        }

        const payload: unknown = await response.json();
        if (!isFamilyHomePayload(payload)) throw new Error("Family home API returned an invalid payload");
        if (activeAuthUserId.current !== authUserId) return;

        setReport(payload);
        setLoadState("ready");
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (requestedAuthUserId && activeAuthUserId.current !== requestedAuthUserId) return;
        setReport(null);
        setLoadState("unavailable");
      }
    }

    void loadFamilyHome();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadFamilyHome();
    }, FAMILY_HOME_REFRESH_INTERVAL_MS);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadFamilyHome();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    const authListener = supabase?.auth.onAuthStateChange((_event, session) => {
      const nextAuthUserId = session?.user.id ?? null;
      if (nextAuthUserId === activeAuthUserId.current) return;
      activeAuthUserId.current = nextAuthUserId;
      setReport(null);
      setLoadState(nextAuthUserId ? "loading" : "authentication_required");
    });

    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      authListener?.data.subscription.unsubscribe();
    };
  }, [retryNonce]);

  async function linkFamily(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFamilyLinkError("");
    setLinkingFamily(true);
    try {
      const session = (await getSupabaseBrowserClient()?.auth.getSession())?.data.session;
      if (!session?.access_token) {
        setLoadState("authentication_required");
        return;
      }
      const response = await fetch("/api/family/link", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ family_id: familyId.trim() }),
      });
      if (!response.ok) {
        const payload = await response.json() as { error?: { message?: string } };
        setFamilyLinkError(payload.error?.message ?? "連携できませんでした。");
        return;
      }
      setLoadState("loading");
      setRetryNonce((value) => value + 1);
    } catch {
      setFamilyLinkError("通信状態を確認して、もう一度お試しください。");
    } finally {
      setLinkingFamily(false);
    }
  }

  if (!report) {
    return (
      <div className="family-home-app">
        <FamilyHeader />
        <main id="home" className="family-home-main">
          <section className="home-data-state" aria-live="polite">
            {loadState === "loading" ? (
              <>
                <span className="home-data-state-mark" aria-hidden="true">●</span>
                <h1>見守り情報を読み込んでいます</h1>
                <p>ログイン中のご家族に登録された情報を確認しています。</p>
              </>
            ) : null}
            {loadState === "unassigned" ? (
              <>
                <span className="home-data-state-mark" aria-hidden="true">＋</span>
                <h1>ファミリーIDを入力してください</h1>
                <p>ご家族と共有しているファミリーIDを入力すると、このGoogleアカウントで見守り情報を確認できます。</p>
                <form className="family-link-form" onSubmit={linkFamily}>
                  <label htmlFor="family-id">ファミリーID</label>
                  <input id="family-id" name="family-id" value={familyId} onChange={(event) => setFamilyId(event.target.value)} autoComplete="off" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
                  <button className="home-data-state-action" type="submit" disabled={linkingFamily}>{linkingFamily ? "連携しています…" : "家族と連携する"}</button>
                  {familyLinkError ? <p className="family-link-error" role="alert">{familyLinkError}</p> : null}
                </form>
              </>
            ) : null}
            {loadState === "authentication_required" ? (
              <>
                <span className="home-data-state-mark" aria-hidden="true">↻</span>
                <h1>ログイン状態を確認できませんでした</h1>
                <p>もう一度Googleアカウントでログインしてください。</p>
                <a className="home-data-state-action" href="/login">ログイン画面へ</a>
              </>
            ) : null}
            {loadState === "unavailable" ? (
              <>
                <span className="home-data-state-mark" aria-hidden="true">!</span>
                <h1>見守り情報を取得できませんでした</h1>
                <p>家族情報は表示していません。通信状態を確認して、もう一度お試しください。</p>
                <button
                  className="home-data-state-action"
                  type="button"
                  onClick={() => {
                    setLoadState("loading");
                    setRetryNonce((value) => value + 1);
                  }}
                >
                  再読み込み
                </button>
              </>
            ) : null}
          </section>
        </main>
        <FamilyBottomNavigation active="home" />
      </div>
    );
  }

  const status = statusContent[report.status];
  const highlightOrder: DailyStateKey[] = [
    "meal",
    "outing",
    "sleep",
    "mood",
    "activity",
    "physical_condition",
  ];
  const insight = report.ai_insight || report.baseline_changes[0]?.summary;
  const careRecipientName = report.care_recipient.display_name;
  const profilePhoto = careRecipientName.includes("鈴木") || careRecipientName.includes("正一")
    ? "/shoichi-profile.png?v=1"
    : "/mother-profile.jpg";

  return (
    <div className="family-home-app">
      <FamilyHeader />

      <main id="home" className="family-home-main">
        <section className="person-status-card" aria-labelledby="today-person-name">
          <div className="person-summary">
            <Image className="mother-avatar" src={profilePhoto} width={76} height={76} alt={`${careRecipientName}のプロフィール写真`} priority unoptimized />
            <div>
              <p className="relationship-label">見守り中</p>
              <h1 id="today-person-name">{careRecipientName}</h1>
              <p>
                {report.last_call
                  ? `最終通話 ${formatCallDateTime(report.last_call.called_at)}`
                  : "通話記録はまだありません"}
              </p>
            </div>
          </div>

          <div className={`overall-status-panel status-${report.status}`}>
            <StatusFace status={report.status} />
            <div className="status-copy">
              <span>{status.eyebrow}</span>
              <h2>{status.label}</h2>
              <p>{report.status_message}</p>
            </div>
          </div>
        </section>

        <FamilyConversationContextCard />

        <section className="home-section highlight-card" aria-labelledby="today-highlights">
          <div className="section-heading">
            <div>
              <span className="section-kicker">TODAY</span>
              <h2 id="today-highlights">今日のハイライト</h2>
            </div>
            {report.last_call ? (
              <span className="call-duration">会話 {formatDuration(report.last_call.duration_seconds)}</span>
            ) : null}
          </div>

          <div className="highlight-list">
            {highlightOrder.map((itemKey) => {
              const observation = report.daily_state[itemKey];
              return observation ? (
                <HighlightRow key={itemKey} itemKey={itemKey} observation={observation} />
              ) : null;
            })}
          </div>

          {insight ? (
          <aside className="ai-insight-card" aria-labelledby="ai-insight-title">
            <div className="ai-insight-heading">
              <span className="sparkle-icon" aria-hidden="true"><i>✦</i></span>
              <div>
                <h2 id="ai-insight-title">AIからの気づき</h2>
              </div>
            </div>
            <p>{insight}</p>
            <small>{report.baseline_changes[0]?.comparison_window ?? "今日の会話から"}</small>
          </aside>
          ) : null}

          <details className="conversation-summary-card">
            <summary>
              <span className="document-icon" aria-hidden="true"><i /><b /><b /></span>
              <span>
                <strong>会話の要約を読む</strong>
                <small>家族に共有できる内容だけを表示します</small>
              </span>
              <span className="summary-arrow" aria-hidden="true">›</span>
            </summary>
            <div className="conversation-summary-body">
              <dl>
                <div>
                  <dt>通話日時</dt>
                  <dd>{report.last_call ? formatCallDateTime(report.last_call.called_at) : "記録なし"}</dd>
                </div>
                <div>
                  <dt>会話時間</dt>
                  <dd>{report.last_call ? formatDuration(report.last_call.duration_seconds) : "記録なし"}</dd>
                </div>
              </dl>
              {report.conversation_topics.length > 0 ? (
                <>
                  <h3>主な話題</h3>
                  <ul className="topic-list">
                    {report.conversation_topics.map((topic) => <li key={topic}>{topic}</li>)}
                  </ul>
                </>
              ) : null}
              <h3>共有可能な会話要約</h3>
              <p>{report.conversation_summary}</p>
              {report.family_shareable_observations[0] ? (
                <div className="observation-note">
                  <strong>AIによる観察</strong>
                  <p>{report.family_shareable_observations[0].summary}</p>
                </div>
              ) : null}
              <p className="privacy-note">会話全文や、本人が家族へ共有しないと決めた内容は表示しません。</p>
            </div>
          </details>
        </section>

        <p className="non-medical-note">MIMORIAは日々の会話から普段との変化をお伝えするサービスです。医療診断や緊急通報を行うものではありません。</p>
      </main>

      <FamilyBottomNavigation active="home" />
    </div>
  );
}
