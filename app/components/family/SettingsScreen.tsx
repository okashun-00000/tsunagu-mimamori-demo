"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "../../lib/supabase-browser";
import type {
  FamilySettingsPayload,
  PrivacyCategoryId,
  PrivacyShareLevel,
} from "../../types/family-care";
import { AccountSettings } from "../auth/AccountSettings";
import { FamilyScreenShell } from "./FamilyChrome";

const shareLabels: Record<PrivacyShareLevel, string> = {
  family_share: "家族共有OK",
  ai_only: "AIのみ",
  confirm_before_share: "本人確認後に共有",
};

const speedLabels: Record<FamilySettingsPayload["ai"]["speaking_speed"], string> = {
  slow: "ゆっくり",
  normal: "ふつう",
  fast: "はやめ",
};

const voiceLabels: Record<FamilySettingsPayload["ai"]["voice_gender"], string> = {
  female: "親しみやすい女性",
  male: "落ち着いた男性",
};

const personalities = [
  { value: "family_supporter", label: "家族公認サポーター", icon: "家" },
  { value: "good_listener", label: "聞き上手", icon: "聴" },
  { value: "calm_male", label: "落ち着いた男性", icon: "穏" },
  { value: "friendly_female", label: "親しみやすい女性", icon: "親" },
] as const;

const personalityLabels = Object.fromEntries(
  personalities.map((item) => [item.value, item.label]),
) as Record<FamilySettingsPayload["ai"]["personality"], string>;

type LoadState = "loading" | "ready" | "unassigned" | "authentication_required" | "unavailable";
type SaveState = "idle" | "saving" | "saved" | "failed";

function isSettingsPayload(value: unknown): value is FamilySettingsPayload {
  if (!value || typeof value !== "object") return false;
  const payload = value as Partial<FamilySettingsPayload>;
  return (
    typeof payload.call?.frequency === "string"
    && typeof payload.call.time_window === "string"
    && typeof payload.call.duration_minutes === "number"
    && typeof payload.call.no_answer_action === "string"
    && (payload.ai?.speaking_speed === "slow" || payload.ai?.speaking_speed === "normal" || payload.ai?.speaking_speed === "fast")
    && typeof payload.ai.personality === "string"
    && (payload.ai.voice_gender === "female" || payload.ai.voice_gender === "male")
    && Array.isArray(payload.privacy)
    && payload.privacy.length === 6
    && payload.privacy.every((item) => (
      typeof item?.id === "string"
      && typeof item.label === "string"
      && typeof item.description === "string"
      && (item.share_level === "family_share" || item.share_level === "ai_only" || item.share_level === "confirm_before_share")
    ))
  );
}

async function responseErrorCode(response: Response) {
  try {
    const value = await response.json() as { error?: { code?: unknown } };
    return typeof value.error?.code === "string" ? value.error.code : "";
  } catch {
    return "";
  }
}

function SettingsDataState({ state, retry }: { state: Exclude<LoadState, "ready">; retry: () => void }) {
  return (
    <section className="home-data-state settings-data-state" aria-live="polite">
      {state === "loading" ? (
        <>
          <span className="home-data-state-mark" aria-hidden="true">●</span>
          <h2>設定を読み込んでいます</h2>
          <p>ログイン中のご家族に登録された設定を確認しています。</p>
        </>
      ) : null}
      {state === "unassigned" ? (
        <>
          <a className="home-data-state-mark home-data-state-mark-link" href="/family/setup" aria-label="家族情報を追加する">＋</a>
          <h2>見守り対象がまだ登録されていません</h2>
          <p>共有ファミリーIDを使って、このGoogleアカウントに家族情報を追加できます。</p>
          <a className="home-data-state-action" href="/family/setup">家族情報を追加する</a>
        </>
      ) : null}
      {state === "authentication_required" ? (
        <>
          <span className="home-data-state-mark" aria-hidden="true">↻</span>
          <h2>ログイン状態を確認できませんでした</h2>
          <p>もう一度Googleアカウントでログインしてください。</p>
          <a className="home-data-state-action" href="/login?next=%2Fsettings">ログイン画面へ</a>
        </>
      ) : null}
      {state === "unavailable" ? (
        <>
          <span className="home-data-state-mark" aria-hidden="true">!</span>
          <h2>設定を取得できませんでした</h2>
          <p>以前の設定や確認用データは表示していません。通信状態を確認して、もう一度お試しください。</p>
          <button className="home-data-state-action" type="button" onClick={retry}>再読み込み</button>
        </>
      ) : null}
    </section>
  );
}

export function SettingsScreen() {
  const [settings, setSettings] = useState<FamilySettingsPayload | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [retryNonce, setRetryNonce] = useState(0);
  const [leaveState, setLeaveState] = useState<"idle" | "leaving" | "failed">("idle");
  const activeAuthUserId = useRef<string | null>(null);
  const requestSequence = useRef(0);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();

    async function loadSettings() {
      const sequence = ++requestSequence.current;
      try {
        const { data } = supabase
          ? await supabase.auth.getSession()
          : { data: { session: null } };
        const session = data.session;
        const authUserId = session?.user.id ?? null;
        if (!active || sequence !== requestSequence.current) return;

        if (!authUserId || !session?.access_token) {
          activeAuthUserId.current = null;
          setSettings(null);
          setSaveState("idle");
          setLoadState("authentication_required");
          return;
        }

        if (activeAuthUserId.current !== authUserId) {
          activeAuthUserId.current = authUserId;
          setSettings(null);
          setSaveState("idle");
          setLoadState("loading");
        }

        const response = await fetch("/api/family/settings", {
          cache: "no-store",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
        });
        if (!active || sequence !== requestSequence.current || activeAuthUserId.current !== authUserId) return;

        if (!response.ok) {
          const code = await responseErrorCode(response);
          if (!active || sequence !== requestSequence.current || activeAuthUserId.current !== authUserId) return;
          setSettings(null);
          setSaveState("idle");
          if (response.status === 401) setLoadState("authentication_required");
          else if (response.status === 403 && code === "family_account_not_found") setLoadState("unassigned");
          else setLoadState("unavailable");
          return;
        }

        const payload: unknown = await response.json();
        if (!isSettingsPayload(payload)) throw new Error("Invalid family settings payload");
        if (!active || sequence !== requestSequence.current || activeAuthUserId.current !== authUserId) return;
        setSettings(payload);
        setSaveState("idle");
        setLoadState("ready");
      } catch {
        if (!active || sequence !== requestSequence.current) return;
        setSettings(null);
        setSaveState("idle");
        setLoadState("unavailable");
      }
    }

    void loadSettings();
    const authListener = supabase?.auth.onAuthStateChange((_event, session) => {
      const nextAuthUserId = session?.user.id ?? null;
      if (nextAuthUserId === activeAuthUserId.current) return;
      requestSequence.current += 1;
      activeAuthUserId.current = nextAuthUserId;
      setSettings(null);
      setSaveState("idle");
      setLoadState(nextAuthUserId ? "loading" : "authentication_required");
      if (nextAuthUserId) void loadSettings();
    });

    return () => {
      active = false;
      requestSequence.current += 1;
      authListener?.data.subscription.unsubscribe();
    };
  }, [retryNonce]);

  function updateCall<K extends keyof FamilySettingsPayload["call"]>(
    key: K,
    value: FamilySettingsPayload["call"][K],
  ) {
    setSettings((current) => current ? { ...current, call: { ...current.call, [key]: value } } : current);
    setSaveState("idle");
  }

  function updateAi<K extends keyof FamilySettingsPayload["ai"]>(
    key: K,
    value: FamilySettingsPayload["ai"][K],
  ) {
    setSettings((current) => current ? { ...current, ai: { ...current.ai, [key]: value } } : current);
    setSaveState("idle");
  }

  function updatePrivacy(id: PrivacyCategoryId, shareLevel: PrivacyShareLevel) {
    setSettings((current) => current ? {
      ...current,
      privacy: current.privacy.map((category) => (
        category.id === id ? { ...category, share_level: shareLevel } : category
      )),
    } : current);
    setSaveState("idle");
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || saveState === "saving") return;
    const submittedSettings = settings;
    const expectedAuthUserId = activeAuthUserId.current;
    setSaveState("saving");

    try {
      const supabase = getSupabaseBrowserClient();
      const { data } = supabase
        ? await supabase.auth.getSession()
        : { data: { session: null } };
      const session = data.session;
      if (!session?.access_token || !expectedAuthUserId || session.user.id !== expectedAuthUserId) {
        setSettings(null);
        setLoadState("authentication_required");
        setSaveState("idle");
        return;
      }

      const response = await fetch("/api/family/settings", {
        method: "PATCH",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          call: submittedSettings.call,
          ai: submittedSettings.ai,
          privacy: submittedSettings.privacy.map(({ id, share_level }) => ({ id, share_level })),
        }),
      });
      if (activeAuthUserId.current !== expectedAuthUserId) return;
      if (!response.ok) {
        const code = await responseErrorCode(response);
        if (activeAuthUserId.current !== expectedAuthUserId) return;
        if (response.status === 401) {
          setSettings(null);
          setLoadState("authentication_required");
          setSaveState("idle");
        } else if (response.status === 403 && code === "family_account_not_found") {
          setSettings(null);
          setLoadState("unassigned");
          setSaveState("idle");
        } else {
          setSaveState("failed");
        }
        return;
      }

      const payload: unknown = await response.json();
      if (!isSettingsPayload(payload)) throw new Error("Invalid family settings payload");
      if (activeAuthUserId.current !== expectedAuthUserId) return;
      setSettings(payload);
      setSaveState("saved");
    } catch {
      if (activeAuthUserId.current === expectedAuthUserId) setSaveState("failed");
    }
  }

  const retry = () => {
    setSettings(null);
    setSaveState("idle");
    setLoadState("loading");
    setRetryNonce((value) => value + 1);
  };

  const busy = saveState === "saving";

  async function leaveFamily() {
    if (leaveState === "leaving" || !window.confirm("現在の家族IDから退出しますか？家族のデータ本体は削除されません。")) return;
    setLeaveState("leaving");
    const session = (await getSupabaseBrowserClient()?.auth.getSession())?.data.session;
    if (!session?.access_token) {
      window.location.assign("/login?next=%2Ffamily%2Fsetup");
      return;
    }
    try {
      const response = await fetch("/api/family/link", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      window.location.replace("/family/setup");
    } catch {
      setLeaveState("failed");
    }
  }

  return (
    <FamilyScreenShell
      active="settings"
      eyebrow="SETTINGS"
      title="設定"
      description="電話のかけ方、AIの話し方、家族へ共有する範囲を本人に合わせて調整できます。"
    >
      {!settings || loadState !== "ready" ? (
        <SettingsDataState state={loadState === "ready" ? "unavailable" : loadState} retry={retry} />
      ) : (
        <form className="settings-form" onSubmit={saveSettings} aria-busy={busy}>
          <details className="family-panel settings-panel">
            <summary>
              <span className="settings-title-line"><h2 id="call-settings-title">電話の設定</h2><b aria-hidden="true">⌃</b></span>
              <span className="settings-preview">
                <span className="preview-row"><i aria-hidden="true">☎</i><strong>電話の頻度</strong><em>{settings.call.frequency}</em><b>›</b></span>
                <span className="preview-row"><i aria-hidden="true">◷</i><strong>電話の時間帯</strong><em>{settings.call.time_window}</em><b>›</b></span>
                <span className="preview-row"><i aria-hidden="true">◴</i><strong>1回の会話時間の目安</strong><em>{settings.call.duration_minutes}分</em><b>›</b></span>
                <span className="preview-row"><i aria-hidden="true">↻</i><strong>出なかったときの動作</strong><em>{settings.call.no_answer_action}</em><b>›</b></span>
              </span>
            </summary>
            <div className="settings-expanded">
              <div className="settings-row"><label htmlFor="frequency">電話の頻度</label><select disabled={busy} id="frequency" name="frequency" value={settings.call.frequency} onChange={(event) => updateCall("frequency", event.target.value)}><option>毎日</option><option>週5回</option><option>週3回</option><option>週1回</option></select></div>
              <div className="settings-row"><label htmlFor="time-window">電話の時間帯</label><select disabled={busy} id="time-window" name="time-window" value={settings.call.time_window} onChange={(event) => updateCall("time_window", event.target.value)}><option>9:00〜11:00</option><option>13:00〜15:00</option><option>17:00〜19:00</option></select></div>
              <div className="settings-row"><label htmlFor="duration">1回の会話目安</label><select disabled={busy} id="duration" name="duration" value={String(settings.call.duration_minutes)} onChange={(event) => updateCall("duration_minutes", Number(event.target.value))}><option value="3">3分</option><option value="5">5分</option><option value="10">10分</option></select></div>
              <div className="settings-row"><label htmlFor="no-answer">出なかったとき</label><select disabled={busy} id="no-answer" name="no-answer" value={settings.call.no_answer_action} onChange={(event) => updateCall("no_answer_action", event.target.value)}><option>10分後に再発信</option><option>その日は再発信しない</option><option>家族へ近況として通知</option></select></div>
            </div>
          </details>

          <details className="family-panel settings-panel">
            <summary>
              <span className="settings-title-line"><h2 id="ai-settings-title">AIの設定</h2><b aria-hidden="true">⌃</b></span>
              <span className="settings-preview">
                <span className="preview-row"><i aria-hidden="true">♬</i><strong>話す速度</strong><em>{speedLabels[settings.ai.speaking_speed]}</em><b>›</b></span>
                <span className="preview-row"><i aria-hidden="true">◉</i><strong>会話スタイル / 人格</strong><em>{personalityLabels[settings.ai.personality]}</em><b>›</b></span>
                <span className="preview-row"><i aria-hidden="true">◖</i><strong>AIの声</strong><em>{voiceLabels[settings.ai.voice_gender]}</em><b>›</b></span>
              </span>
            </summary>
            <div className="settings-expanded ai-settings-expanded">
              <fieldset className="segmented-fieldset" disabled={busy}><legend>話す速度</legend><div>{(["slow", "normal", "fast"] as const).map((value) => <label key={value}><input type="radio" name="speed" value={value} checked={settings.ai.speaking_speed === value} onChange={() => updateAi("speaking_speed", value)} /><span>{speedLabels[value]}</span></label>)}</div></fieldset>
              <fieldset className="personality-fieldset" disabled={busy}><legend>会話スタイル / 人格</legend><div>{personalities.map((item) => <label key={item.value}><input aria-label={item.label} type="radio" name="personality" value={item.value} checked={settings.ai.personality === item.value} onChange={() => updateAi("personality", item.value)} /><span><b aria-hidden="true">{item.icon}</b><strong>{item.label}</strong></span></label>)}</div></fieldset>
              <fieldset className="segmented-fieldset voice-fieldset" disabled={busy}><legend>AIの声</legend><div>{(["female", "male"] as const).map((value) => <label key={value}><input type="radio" name="voice" value={value} checked={settings.ai.voice_gender === value} onChange={() => updateAi("voice_gender", value)} /><span>{value === "female" ? "女性の声" : "男性の声"}</span></label>)}</div></fieldset>
            </div>
          </details>

          <details className="family-panel settings-panel privacy-settings-panel">
            <summary>
              <span className="settings-title-line"><h2 id="privacy-settings-title">プライバシー設定</h2><b aria-hidden="true">⌃</b></span>
              <span className="settings-preview">
                {settings.privacy.map((category) => <span className="preview-row" key={category.id}><i className="privacy-topic-icon" aria-hidden="true" /><strong>{category.label}</strong><em>{shareLabels[category.share_level]}</em><b>›</b></span>)}
              </span>
            </summary>
            <div className="settings-expanded">
              <p className="settings-intro">話題ごとに、家族への共有範囲を設定できます。</p>
              <div className="privacy-setting-list">
                {settings.privacy.map((category) => (
                  <fieldset className="privacy-category" key={category.id} disabled={busy}>
                    <legend><strong>{category.label}</strong><small>{category.description}</small></legend>
                    <div>
                      {(Object.keys(shareLabels) as PrivacyShareLevel[]).map((level) => (
                        <label key={level}><input type="radio" name={`privacy-${category.id}`} value={level} checked={category.share_level === level} onChange={() => updatePrivacy(category.id, level)} /><span>{shareLabels[level]}</span></label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
            </div>
          </details>

          <div className="save-settings-bar">
            <p className={`settings-save-message settings-save-${saveState}`} role="status" aria-live="polite">
              {saveState === "saved" ? "設定を保存しました" : null}
              {saveState === "failed" ? "設定を保存できませんでした。通信状態を確認して、もう一度お試しください。" : null}
            </p>
            <button type="submit" disabled={busy}>{busy ? "保存しています…" : "変更を保存"}</button>
          </div>
        </form>
      )}
      {loadState === "ready" ? (
        <section className="family-panel family-leave-panel">
          <div><h2>Family IDとの連携</h2><p>現在の家族から退出して、別のFamily IDを入力できます。保存済みの家族データは削除されません。</p></div>
          <button type="button" disabled={leaveState === "leaving"} onClick={() => void leaveFamily()}>
            {leaveState === "leaving" ? "退出しています…" : "この家族IDから退出"}
          </button>
          {leaveState === "failed" ? <p className="family-leave-error" role="alert">退出できませんでした。通信状態を確認して、もう一度お試しください。</p> : null}
        </section>
      ) : null}
      <AccountSettings />
    </FamilyScreenShell>
  );
}
