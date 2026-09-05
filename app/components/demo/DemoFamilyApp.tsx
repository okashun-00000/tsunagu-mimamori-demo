"use client";

import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";
import type { DailyStateKey } from "../../types/family-care";
import {
  demoDate,
  demoPeople,
  formatDemoDate,
  formatDemoDateTime,
  formatDuration,
  type DemoPerson,
  type DemoReport,
} from "../../demo/demo-data";
import { MimoriaLogo } from "../family/FamilyChrome";
import DemoCallExperience from "./DemoCallExperience";
import DemoRecordsView from "./DemoRecordsView";
import { DemoNavigationIcon, DemoObservationIcon, DemoStatusFace } from "./DemoVisuals";

type DemoView = "home" | "records" | "profile" | "settings" | "call";

const navigation: ReadonlyArray<{ id: Exclude<DemoView, "call">; label: string; icon: "home" | "record" | "profile" | "settings" }> = [
  { id: "home", label: "ホーム", icon: "home" },
  { id: "records", label: "記録", icon: "record" },
  { id: "profile", label: "プロフィール", icon: "profile" },
  { id: "settings", label: "設定", icon: "settings" },
];

function storageKey(personId: DemoPerson["id"]) {
  return `mimoria:judge-demo:${personId}`;
}

function readStoredReport(personId: DemoPerson["id"]): DemoReport | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = window.sessionStorage.getItem(storageKey(personId));
    return saved ? JSON.parse(saved) as DemoReport : null;
  } catch {
    window.sessionStorage.removeItem(storageKey(personId));
    return null;
  }
}

function DemoHeader({ onBack }: { onBack?: () => void }) {
  return (
    <header className="demo-detail-header">
      <div className="demo-detail-header-inner">
        {onBack ? (
          <button className="demo-back-button" type="button" onClick={onBack}>
            <span aria-hidden="true">‹</span> 体験する人を選ぶ
          </button>
        ) : (
          <a className="demo-back-button" href="/login?logout=1">
            <span aria-hidden="true">‹</span> ログイン画面へ戻る
          </a>
        )}
        <MimoriaLogo />
        <span className="demo-header-label">審査デモ</span>
      </div>
    </header>
  );
}

function DemoLanding({ onSelect }: { onSelect: (person: DemoPerson) => void }) {
  return (
    <div className="demo-judge-app">
      <DemoHeader />
      <main className="demo-landing-main">
        <section className="demo-intro">
          <span className="demo-eyebrow">MIMORIA EXPERIENCE</span>
          <h1>家族を、そっと近くに感じる見守り</h1>
          <p>MIMORIAとの自然な会話から届く、ご家族のいつもの様子と小さな変化をご覧ください。</p>
        </section>

        <section aria-labelledby="demo-person-heading">
          <div className="demo-section-title">
            <div>
              <span>DEMO FAMILY</span>
              <h2 id="demo-person-heading">体験する方を選んでください</h2>
            </div>
            <p>すべて仮データです</p>
          </div>
          <div className="demo-person-grid">
            {demoPeople.map((person) => (
              <article className={`demo-person-card demo-person-${person.report.status}`} key={person.id}>
                <div className="demo-person-photo-wrap">
                  <Image src={person.photo} alt={`${person.name}のプロフィール写真`} fill sizes="(max-width: 720px) 100vw, 280px" unoptimized />
                  <span className={`demo-person-status status-${person.report.status}`}>{person.report.statusLabel}</span>
                </div>
                <div className="demo-person-card-body">
                  <p>{person.relation}・{person.age}歳</p>
                  <h3>{person.name}</h3>
                  <span>{person.fullName}・{person.location}</span>
                  <p className="demo-person-summary">{person.report.statusMessage}</p>
                  {person.canCall ? (
                    <div className="demo-call-available"><span aria-hidden="true">●</span> MIMORIAとの会話を体験できます</div>
                  ) : null}
                  <button type="button" onClick={() => onSelect(person)}>
                    この人の情報を見る <span aria-hidden="true">→</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>

        <aside className="demo-privacy-note">
          <span aria-hidden="true">⌾</span>
          <div><strong>保存する内容を限定しています</strong><p>通話結果の要約と項目別の状態はデータベースへ保存します。音声と会話全文は保存しません。</p></div>
        </aside>
      </main>
    </div>
  );
}

function DemoFamilyMessageCard({ person }: { person: DemoPerson }) {
  const [content, setContent] = useState("");
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const normalized = content.replace(/\s+/gu, " ").trim();
  const characterCount = [...content].length;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void fetch(`/api/demo/message?personId=${encodeURIComponent(person.id)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("load_failed");
        const payload = await response.json() as { message?: unknown };
        if (payload.message !== null && typeof payload.message !== "string") {
          throw new Error("invalid_response");
        }
        if (active) setSavedMessage(payload.message ?? null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (active) setFeedback("保存済みの内容を取得できませんでした。");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [person.id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!normalized || characterCount > 160 || saving) return;
    setSaving(true);
    setFeedback("");
    try {
      const response = await fetch(
        `/api/demo/message?personId=${encodeURIComponent(person.id)}`,
        {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: normalized }),
        },
      );
      const payload = await response.json() as { message?: unknown };
      if (!response.ok || typeof payload.message !== "string") {
        throw new Error("save_failed");
      }
      setSavedMessage(payload.message);
      setContent("");
      setFeedback("保存しました。次の通話で最初に伝えます。");
    } catch {
      setFeedback("保存できませんでした。時間をおいて再度お試しください。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="home-section family-context-card demo-family-message-card" aria-labelledby="demo-family-message-title">
      <div className="family-context-heading">
        <span className="family-context-icon" aria-hidden="true">✦</span>
        <div>
          <h2 id="demo-family-message-title">MIMORIAに伝えてほしいこと</h2>
          <p>ここで保存した内容は、次の通話でほかの話題より先に伝えます。</p>
        </div>
      </div>
      <form className="family-context-form" onSubmit={save}>
        <label className="visually-hidden" htmlFor={`demo-family-message-${person.id}`}>
          MIMORIAに伝えてほしいこと
        </label>
        <textarea
          id={`demo-family-message-${person.id}`}
          value={content}
          maxLength={160}
          rows={3}
          disabled={saving}
          placeholder="例：明日の午後3時ごろ電話するねと伝えてください"
          onChange={(event) => {
            setContent(event.target.value);
            setFeedback("");
          }}
        />
        <div className="family-context-form-footer">
          <span>{characterCount}/160文字</span>
          <button
            className="family-context-save"
            type="submit"
            disabled={!normalized || characterCount > 160 || saving}
          >
            {saving ? "保存中…" : "MIMORIAに伝える"}
          </button>
        </div>
      </form>
      <div className="family-context-feedback" aria-live="polite" role="status">
        {feedback ? <p className={feedback.startsWith("保存しました") ? "family-context-success" : "family-context-error"}>{feedback}</p> : null}
      </div>
      <div className="family-context-list" aria-busy={loading}>
        <div className="family-context-list-heading"><h3>現在の最優先メッセージ</h3></div>
        {loading ? <p className="family-context-empty">読み込み中…</p> : null}
        {!loading && !savedMessage ? <p className="family-context-empty">まだ登録されていません。</p> : null}
        {!loading && savedMessage ? (
          <article className="family-context-item">
            <div className="family-context-item-copy"><span>ご家族から</span><p>「{savedMessage}」</p></div>
          </article>
        ) : null}
      </div>
    </section>
  );
}

function DemoHome({ person, report, hasFreshReport, onCall }: { person: DemoPerson; report: DemoReport; hasFreshReport: boolean; onCall: () => void }) {
  const observations = Object.entries(report.dailyState) as Array<[DailyStateKey, NonNullable<DemoReport["dailyState"][DailyStateKey]>]>;
  const reportDate = hasFreshReport ? new Date() : demoDate(1);

  return (
    <>
      {person.canCall ? (
        <section className="demo-call-entry">
          <div>
            <span className="demo-live-dot" aria-hidden="true" />
            <div><strong>MIMORIAとの会話を体験</strong><p>{person.name}になって、MIMORIAとお話しください</p></div>
          </div>
          <button type="button" onClick={onCall}>MIMORIAとの会話を試す <span aria-hidden="true">→</span></button>
        </section>
      ) : null}

      {person.canCall ? <DemoFamilyMessageCard person={person} /> : null}

      <section className="person-status-card">
        <div className="person-summary">
          <Image className="demo-profile-photo" src={person.photo} alt={`${person.name}のプロフィール写真`} width={76} height={76} priority unoptimized />
          <div><p className="relationship-label">見守り中</p><h1>{person.name}</h1><p>{person.fullName}・{person.relation}・{person.age}歳</p></div>
        </div>
        <div className={`overall-status-panel status-${report.status}`}>
          <DemoStatusFace report={report} />
          <div className="status-copy">
            <span>{hasFreshReport ? "今回の会話で更新" : `${formatDemoDate(reportDate, false)}時点の様子`}</span>
            <h2>{report.statusLabel}</h2>
            <p>{report.statusMessage}</p>
          </div>
        </div>
      </section>

      {!hasFreshReport ? <div className="demo-data-boundary"><span>{formatDemoDate(reportDate)}までのデモデータ</span></div> : null}

      <section className="home-section highlight-card">
        <div className="section-heading"><div><span className="section-kicker">LAST CONVERSATION</span><h2>{hasFreshReport ? "今回のハイライト" : "前回のハイライト"}</h2></div><span className="call-duration">会話 {formatDuration(report.durationSeconds)}</span></div>
        <div className="highlight-list">
          {observations.map(([key, item]) => (
            <article className="highlight-row" key={key}>
              <DemoObservationIcon itemKey={key} />
              <div className="highlight-copy"><div className="highlight-heading"><h3>{item.label}</h3><span className="source-tag">{item.source === "self_reported" ? "本人の発言" : "MIMORIAが感じた様子"}</span></div><p>{item.summary}</p></div>
              <span className="row-arrow" aria-hidden="true">›</span>
            </article>
          ))}
        </div>
        <section className="ai-insight-card"><div className="ai-insight-heading"><span className="sparkle-icon" aria-hidden="true"><i>✦</i></span><h2>MIMORIAからの気づき</h2></div><p>{report.insight}</p><small>会話内容と、普段の様子をもとにしています</small></section>
        <details className="conversation-summary-card">
          <summary><span className="document-icon" aria-hidden="true"><i /><b /><b /></span><span><strong>会話のまとめ</strong><small>{formatDemoDateTime(reportDate)}・{formatDuration(report.durationSeconds)}</small></span><span className="summary-arrow">›</span></summary>
          <div className="conversation-summary-body"><h3>ご家族に共有する内容</h3><p>{report.summary}</p><h3>話したこと</h3><ul className="topic-list">{report.topics.map((topic) => <li key={topic}>{topic}</li>)}</ul><p className="privacy-note">会話の全文ではなく、ご家族に共有できる要点だけを表示しています。</p></div>
        </details>
      </section>
    </>
  );
}

function DemoProfile({ person }: { person: DemoPerson }) {
  return (
    <>
      <header className="family-page-heading"><span className="demo-page-kicker">PROFILE</span><h1>{person.name}について</h1><p>MIMORIAが自然にお話しするために、ご家族から教えていただく情報です。</p></header>
      <section className="family-panel profile-hero"><Image className="demo-profile-photo demo-profile-photo-large" src={person.photo} alt={`${person.name}のプロフィール写真`} width={120} height={120} unoptimized /><h2>{person.fullName}さん</h2><p>{person.relation}・{person.age}歳・{person.location}</p></section>
      <section className="family-panel profile-info-panel"><div className="panel-heading-row"><h2>基本情報</h2><span className="demo-view-only">閲覧のみ</span></div><dl className="profile-info-list"><div><dt>氏名</dt><dd>{person.fullName}</dd></div><div><dt>生年月日</dt><dd>{person.birthday}</dd></div><div><dt>居住地</dt><dd>{person.location}</dd></div></dl></section>
      <ProfileList title="好きなこと" items={person.profile.interests} />
      <ProfileList title="よく話す話題" items={person.profile.favoriteTopics} />
      <ProfileList title="普段の暮らし" items={person.profile.routines} ordered />
      <ProfileList title="家族との思い出" items={person.profile.sharedMemories} ordered />
      <p className="demo-settings-note">展示デモのため、プロフィールの変更内容は保存されません。</p>
    </>
  );
}

function ProfileList({ title, items, ordered = false }: { title: string; items: string[]; ordered?: boolean }) {
  return <section className={`family-panel ${ordered ? "demo-profile-list" : "interests-panel"}`}><div className="panel-heading-row"><h2>{title}</h2></div><ul>{items.map((item) => <li key={item}>{ordered ? <span aria-hidden="true">✓</span> : null}{item}</li>)}</ul></section>;
}

function DemoSettings({ person }: { person: DemoPerson }) {
  return (
    <>
      <header className="family-page-heading"><span className="demo-page-kicker">SETTINGS</span><h1>見守りの設定</h1><p>{person.name}に合わせた電話と共有の設定例です。</p></header>
      <section className="family-panel settings-panel"><details open><summary><span className="settings-title-line"><h2>電話の設定</h2><b>⌃</b></span><span className="settings-preview">週3回・午前9:00〜11:00・1回5分</span></summary><div className="settings-expanded"><div className="settings-row"><span>電話の頻度</span><p>週3回</p></div><div className="settings-row"><span>電話の時間帯</span><p>午前9:00〜11:00</p></div><div className="settings-row"><span>1回の会話目安</span><p>5分</p></div></div></details></section>
      <section className="family-panel settings-panel"><details open><summary><span className="settings-title-line"><h2>MIMORIAの話し方</h2><b>⌃</b></span><span className="settings-preview">家族公認サポーター・ゆっくり</span></summary><div className="settings-expanded"><div className="settings-row"><span>会話スタイル</span><p>親しみやすく、話をよく聞く</p></div><div className="settings-row"><span>声の速さ</span><p>ゆっくり</p></div></div></details></section>
      <section className="family-panel settings-panel"><details open><summary><span className="settings-title-line"><h2>家族への共有</h2><b>⌃</b></span><span className="settings-preview">日々の様子のみ</span></summary><div className="settings-expanded"><p>食事・睡眠・外出など、ご本人が家族へ伝えてよい日常の話題だけを共有します。</p></div></details></section>
      <p className="demo-settings-note">展示デモのため、この画面では設定を変更できません。</p>
    </>
  );
}

function DemoNavigation({ view, onChange }: { view: DemoView; onChange: (view: DemoView) => void }) {
  return (
    <nav className="family-bottom-nav demo-bottom-nav" aria-label="デモメニュー"><div className="family-bottom-nav-inner">
      {navigation.map((item) => <button key={item.id} type="button" className={view === item.id ? "is-active" : ""} onClick={() => onChange(item.id)}><DemoNavigationIcon icon={item.icon} /><small>{item.label}</small></button>)}
    </div></nav>
  );
}

export default function DemoFamilyApp() {
  const [selectedId, setSelectedId] = useState<DemoPerson["id"] | null>(null);
  const [view, setView] = useState<DemoView>("home");
  const [latestReport, setLatestReport] = useState<DemoReport | null>(null);
  const person = demoPeople.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;

    void fetch(`/api/demo/records?personId=${encodeURIComponent(selectedId)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const payload = await response.json() as { report?: DemoReport | null };
        return payload.report ?? null;
      })
      .then((report) => {
        if (!active || !report) return;
        setLatestReport(report);
        window.sessionStorage.setItem(storageKey(selectedId), JSON.stringify(report));
      })
      .catch(() => {
        // The seeded judge demo remains usable if the read endpoint is temporarily unavailable.
      });

    return () => {
      active = false;
    };
  }, [selectedId]);

  if (!person) {
    return <DemoLanding onSelect={(next) => { setSelectedId(next.id); setLatestReport(readStoredReport(next.id)); setView("home"); }} />;
  }

  const report = latestReport ?? person.report;
  const resetDemoReport = () => {
    window.sessionStorage.removeItem(storageKey(person.id));
    setLatestReport(null);
    setView("home");
  };

  return (
    <div className="family-home-app demo-family-app demo-judge-shell">
      <DemoHeader onBack={() => { setSelectedId(null); setView("home"); }} />
      <div className="demo-mode-strip">
        <span>体験デモ</span>
        <p>{person.name}の家族画面を表示しています。通話結果の要約はデータベースへ保存されます。</p>
        {latestReport ? (
          <button type="button" onClick={resetDemoReport}>画面の一時表示を戻す</button>
        ) : null}
      </div>
      <main className="family-home-main demo-family-main">
        {view === "home" ? <DemoHome person={person} report={report} hasFreshReport={Boolean(latestReport)} onCall={() => setView("call")} /> : null}
        {view === "records" ? <DemoRecordsView person={person} report={report} hasFreshReport={Boolean(latestReport)} /> : null}
        {view === "profile" ? <DemoProfile person={person} /> : null}
        {view === "settings" ? <DemoSettings person={person} /> : null}
        {view === "call" ? (
          <DemoCallExperience<DemoReport>
            person={person}
            onCancel={() => setView("home")}
            onComplete={(nextReport) => {
              setLatestReport(nextReport);
              window.sessionStorage.setItem(storageKey(person.id), JSON.stringify(nextReport));
              setView("home");
            }}
          />
        ) : null}
      </main>
      {view !== "call" ? <DemoNavigation view={view} onChange={setView} /> : null}
    </div>
  );
}
