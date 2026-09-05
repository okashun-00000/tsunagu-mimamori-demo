"use client";
/* eslint-disable jsx-a11y/media-has-caption -- live AI audio is transcribed in the adjacent aria-live conversation log */

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "../../lib/supabase-browser";
import styles from "./DemoCallExperience.module.css";

const MAX_CALL_DURATION_MS = 5 * 60 * 1_000;

type CallPhase =
  | "ready"
  | "requesting_microphone"
  | "connecting"
  | "active"
  | "analyzing"
  | "complete"
  | "error";

type TranscriptSpeaker = "user" | "assistant";

export type DemoCallTranscriptEntry = {
  id: string;
  itemId: string;
  speaker: TranscriptSpeaker;
  text: string;
  final: boolean;
};

export type DemoCallPerson = {
  id: string;
  name: string;
  profile: {
    interests?: readonly string[];
    favoriteTopics?: readonly string[];
    routines?: readonly string[];
    sharedMemories?: readonly string[];
    [key: string]: unknown;
  };
};

export type DemoCallExperienceProps<TResult = unknown> = {
  person: DemoCallPerson;
  onComplete: (result: TResult) => void;
  onCancel: () => void;
};

type RealtimeEvent = {
  type?: unknown;
  item_id?: unknown;
  previous_item_id?: unknown;
  item?: unknown;
  transcript?: unknown;
  delta?: unknown;
  error?: { message?: unknown };
  response?: { status?: unknown; status_details?: { error?: { message?: unknown } } };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function errorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "マイクの利用が許可されていません。ブラウザの設定からマイクを許可して、もう一度お試しください。";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "利用できるマイクが見つかりませんでした。マイクを接続して、もう一度お試しください。";
  }
  if (error instanceof Error && /[\u3040-\u30ff\u3400-\u9fff]/u.test(error.message)) return error.message;
  return "通話を開始できませんでした。通信環境を確認して、もう一度お試しください。";
}

function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function formatTranscript(entries: readonly DemoCallTranscriptEntry[]): string {
  return entries
    .filter((entry) => entry.text.trim())
    .map((entry) => `${entry.speaker === "user" ? "利用者" : "AI"}: ${entry.text.trim()}`)
    .join("\n");
}

async function accessToken(): Promise<string | null> {
  const client = getSupabaseBrowserClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

async function authorizedHeaders(base: Record<string, string>): Promise<Headers> {
  const headers = new Headers(base);
  const token = await accessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

function responseError(status: number): string {
  if (status === 401 || status === 403) return "デモを利用するための認証を確認してください。";
  if (status === 429) return "ただいま通話が混み合っています。少し待ってから、もう一度お試しください。";
  return "通話サーバーに接続できませんでした。少し待ってから、もう一度お試しください。";
}

function waitForDataChannel(channel: RTCDataChannel): Promise<void> {
  if (channel.readyState === "open") return Promise.resolve();

  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      removeListeners();
      reject(new Error("接続に時間がかかっています。通信環境を確認して、もう一度お試しください。"));
    }, 20_000);

    const handleOpen = () => {
      window.clearTimeout(timeout);
      removeListeners();
      resolve();
    };
    const handleError = () => {
      window.clearTimeout(timeout);
      removeListeners();
      reject(new Error("音声通話の接続に失敗しました。もう一度お試しください。"));
    };
    const removeListeners = () => {
      channel.removeEventListener("open", handleOpen);
      channel.removeEventListener("error", handleError);
    };

    channel.addEventListener("open", handleOpen, { once: true });
    channel.addEventListener("error", handleError, { once: true });
  });
}

export default function DemoCallExperience<TResult = unknown>({
  person,
  onComplete,
  onCancel,
}: DemoCallExperienceProps<TResult>) {
  const [phase, setPhase] = useState<CallPhase>("ready");
  const [transcript, setTranscript] = useState<DemoCallTranscriptEntry[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const transcriptLogRef = useRef<HTMLDivElement>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const microphoneStreamRef = useRef<MediaStream | null>(null);
  const transcriptRef = useRef<DemoCallTranscriptEntry[]>([]);
  const assistantDraftsRef = useRef(new Map<string, string>());
  const conversationArrivalRef = useRef<string[]>([]);
  const conversationPreviousRef = useRef(new Map<string, string | null>());
  const pendingUserTranscriptionsRef = useRef(new Set<string>());
  const transcriptionWaitersRef = useRef(new Set<() => void>());
  const startedAtRef = useRef<string | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const maximumTimerRef = useRef<number | null>(null);
  const requestAbortRef = useRef<AbortController | null>(null);
  const endingRef = useRef(false);
  const activeRef = useRef(false);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);

  const replaceTranscript = useCallback((next: DemoCallTranscriptEntry[]) => {
    transcriptRef.current = next;
    if (mountedRef.current) setTranscript(next);
  }, []);

  const orderedConversationItemIds = useCallback((): string[] => {
    const arrival = conversationArrivalRef.current;
    const known = new Set(arrival);
    const remaining = new Set(arrival);
    const ordered: string[] = [];

    // Realtime conversation items form a linked list through previous_item_id.
    // Resolve that list instead of trusting transcription completion order.
    while (remaining.size) {
      let progressed = false;
      for (const itemId of arrival) {
        if (!remaining.has(itemId)) continue;
        const previousItemId = conversationPreviousRef.current.get(itemId);
        if (
          previousItemId === null ||
          previousItemId === undefined ||
          !known.has(previousItemId) ||
          ordered.includes(previousItemId)
        ) {
          const previousIndex = previousItemId ? ordered.indexOf(previousItemId) : -1;
          if (previousIndex >= 0) ordered.splice(previousIndex + 1, 0, itemId);
          else ordered.push(itemId);
          remaining.delete(itemId);
          progressed = true;
        }
      }
      if (!progressed) {
        for (const itemId of arrival) {
          if (remaining.delete(itemId)) ordered.push(itemId);
        }
      }
    }

    return ordered;
  }, []);

  const sortTranscript = useCallback(
    (entries: DemoCallTranscriptEntry[]) => {
      const rank = new Map(orderedConversationItemIds().map((itemId, index) => [itemId, index]));
      return entries.sort((left, right) => {
        const leftRank = rank.get(left.itemId) ?? Number.MAX_SAFE_INTEGER;
        const rightRank = rank.get(right.itemId) ?? Number.MAX_SAFE_INTEGER;
        return leftRank - rightRank;
      });
    },
    [orderedConversationItemIds],
  );

  const reserveConversationItem = useCallback(
    (itemId: string, previousItemId?: string | null) => {
      if (!conversationArrivalRef.current.includes(itemId)) {
        conversationArrivalRef.current.push(itemId);
      }
      if (previousItemId !== undefined) {
        conversationPreviousRef.current.set(itemId, previousItemId);
      }
      if (transcriptRef.current.length > 1) {
        replaceTranscript(sortTranscript([...transcriptRef.current]));
      }
    },
    [replaceTranscript, sortTranscript],
  );

  const upsertTranscript = useCallback(
    (entry: DemoCallTranscriptEntry) => {
      const existingIndex = transcriptRef.current.findIndex((item) => item.id === entry.id);
      const next = [...transcriptRef.current];
      if (existingIndex >= 0) next[existingIndex] = entry;
      else next.push(entry);
      replaceTranscript(sortTranscript(next));
    },
    [replaceTranscript, sortTranscript],
  );

  const settleUserTranscription = useCallback((itemId: string) => {
    pendingUserTranscriptionsRef.current.delete(itemId);
    if (pendingUserTranscriptionsRef.current.size) return;
    for (const resolve of transcriptionWaitersRef.current) resolve();
    transcriptionWaitersRef.current.clear();
  }, []);

  const releaseTranscriptionWaiters = useCallback(() => {
    pendingUserTranscriptionsRef.current.clear();
    for (const resolve of transcriptionWaitersRef.current) resolve();
    transcriptionWaitersRef.current.clear();
  }, []);

  const waitForPendingTranscriptions = useCallback(async () => {
    // Give VAD a brief chance to commit the final utterance before inspecting the
    // pending set, then cap the wait so the result screen never feels stuck.
    await new Promise<void>((resolve) => window.setTimeout(resolve, 150));
    if (!pendingUserTranscriptionsRef.current.size) return;

    await new Promise<void>((resolve) => {
      let timeout = 0;
      const finish = () => {
        window.clearTimeout(timeout);
        transcriptionWaitersRef.current.delete(finish);
        resolve();
      };
      transcriptionWaitersRef.current.add(finish);
      timeout = window.setTimeout(finish, 1_650);
      if (!pendingUserTranscriptionsRef.current.size) finish();
    });
  }, []);

  const cleanup = useCallback(() => {
    activeRef.current = false;
    requestAbortRef.current?.abort();
    requestAbortRef.current = null;

    if (elapsedTimerRef.current !== null) window.clearInterval(elapsedTimerRef.current);
    if (maximumTimerRef.current !== null) window.clearTimeout(maximumTimerRef.current);
    elapsedTimerRef.current = null;
    maximumTimerRef.current = null;

    const channel = dataChannelRef.current;
    dataChannelRef.current = null;
    if (channel) {
      channel.onmessage = null;
      channel.onclose = null;
      if (channel.readyState !== "closed") channel.close();
    }

    const peer = peerRef.current;
    peerRef.current = null;
    if (peer) {
      peer.ontrack = null;
      peer.onconnectionstatechange = null;
      peer.close();
    }

    microphoneStreamRef.current?.getTracks().forEach((track) => track.stop());
    microphoneStreamRef.current = null;

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.srcObject = null;
    }
    releaseTranscriptionWaiters();
  }, [releaseTranscriptionWaiters]);

  const handleRealtimeEvent = useCallback(
    (message: MessageEvent<string>) => {
      let event: RealtimeEvent;
      try {
        const parsed: unknown = JSON.parse(message.data);
        if (!isRecord(parsed)) return;
        event = parsed as RealtimeEvent;
      } catch {
        return;
      }

      const type = typeof event.type === "string" ? event.type : "";
      const itemId = typeof event.item_id === "string" ? event.item_id : null;
      const previousItemId =
        event.previous_item_id === null
          ? null
          : typeof event.previous_item_id === "string"
            ? event.previous_item_id
            : undefined;
      const eventItem = isRecord(event.item) ? event.item : null;
      const nestedItemId = eventItem && typeof eventItem.id === "string" ? eventItem.id : null;

      if (type === "conversation.item.added" || type === "conversation.item.created") {
        if (nestedItemId) reserveConversationItem(nestedItemId, previousItemId);
        return;
      }

      if (type === "input_audio_buffer.speech_started" || type === "input_audio_buffer.committed") {
        if (itemId) {
          reserveConversationItem(itemId, previousItemId);
          pendingUserTranscriptionsRef.current.add(itemId);
        }
        return;
      }

      if (type === "conversation.item.input_audio_transcription.completed" && itemId) {
        reserveConversationItem(itemId, previousItemId);
        if (typeof event.transcript === "string" && event.transcript.trim()) {
          upsertTranscript({
            id: `user-${itemId}`,
            itemId,
            speaker: "user",
            text: event.transcript.trim(),
            final: true,
          });
        }
        settleUserTranscription(itemId);
        return;
      }

      if (type === "conversation.item.input_audio_transcription.failed" && itemId) {
        settleUserTranscription(itemId);
        return;
      }

      if (
        (type === "response.output_audio_transcript.delta" || type === "response.audio_transcript.delta") &&
        itemId &&
        typeof event.delta === "string"
      ) {
        const id = `assistant-${itemId}`;
        reserveConversationItem(itemId, previousItemId);
        const nextText = `${assistantDraftsRef.current.get(id) ?? ""}${event.delta}`;
        assistantDraftsRef.current.set(id, nextText);
        upsertTranscript({ id, itemId, speaker: "assistant", text: nextText, final: false });
        return;
      }

      if (
        (type === "response.output_audio_transcript.done" || type === "response.audio_transcript.done") &&
        itemId &&
        typeof event.transcript === "string"
      ) {
        const id = `assistant-${itemId}`;
        reserveConversationItem(itemId, previousItemId);
        const text = event.transcript.trim() || assistantDraftsRef.current.get(id)?.trim() || "";
        assistantDraftsRef.current.delete(id);
        if (text) upsertTranscript({ id, itemId, speaker: "assistant", text, final: true });
        return;
      }

      if (type === "error") {
        return;
      }

      if (type === "response.done" && event.response?.status === "failed") {
        return;
      }
    },
    [reserveConversationItem, settleUserTranscription, upsertTranscript],
  );

  const analyze = useCallback(
    async (endedAt: string) => {
      setPhase("analyzing");
      const entries = transcriptRef.current
        .filter((entry) => entry.text.trim())
        .map(({ speaker, text }) => ({ speaker, text: text.trim() }));
      const transcriptText = formatTranscript(transcriptRef.current);
      if (!transcriptText) {
        throw new Error("会話内容を確認できませんでした。少し会話してから終了してください。");
      }

      const startedAt = startedAtRef.current ?? endedAt;
      const durationSeconds = Math.max(
        1,
        Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1_000),
      );

      const controller = new AbortController();
      requestAbortRef.current = controller;
      const response = await fetch("/api/demo/analyze", {
        method: "POST",
        headers: await authorizedHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          personId: person.id,
          startedAt,
          endedAt,
          durationSeconds,
          transcript: entries,
        }),
        signal: controller.signal,
      });
      requestAbortRef.current = null;

      if (!response.ok) throw new Error(responseError(response.status));
      const payload: unknown = await response.json();
      if (!isRecord(payload) || (!("result" in payload) && !("report" in payload))) {
        throw new Error("会話結果を画面に反映できませんでした。もう一度お試しください。");
      }

      if (!mountedRef.current) return;
      setPhase("complete");
      onComplete(("result" in payload ? payload.result : payload.report) as TResult);
    },
    [onComplete, person.id],
  );

  const finishCall = useCallback(async () => {
    if (endingRef.current || !activeRef.current) return;
    endingRef.current = true;
    const endedAt = new Date().toISOString();
    setPhase("analyzing");
    microphoneStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = false;
    });

    try {
      await waitForPendingTranscriptions();
      cleanup();
      await analyze(endedAt);
    } catch (caught) {
      if (!mountedRef.current || (caught instanceof DOMException && caught.name === "AbortError")) return;
      setError(errorMessage(caught));
      setPhase("error");
    } finally {
      endingRef.current = false;
    }
  }, [analyze, cleanup, waitForPendingTranscriptions]);

  const startCall = useCallback(async () => {
    if (phase !== "ready" && phase !== "error") return;
    cleanup();
    const generation = ++generationRef.current;
    endingRef.current = false;
    assistantDraftsRef.current.clear();
    conversationArrivalRef.current = [];
    conversationPreviousRef.current.clear();
    pendingUserTranscriptionsRef.current.clear();
    startedAtRef.current = null;
    replaceTranscript([]);
    setElapsedSeconds(0);
    setError(null);
    setPhase("requesting_microphone");

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
        throw new Error("このブラウザでは音声通話を利用できません。最新版のブラウザでお試しください。");
      }
      const microphone = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      microphoneStreamRef.current = microphone;
      if (!mountedRef.current || generation !== generationRef.current) {
        microphone.getTracks().forEach((track) => track.stop());
        return;
      }

      setPhase("connecting");
      const peer = new RTCPeerConnection();
      peerRef.current = peer;
      microphone.getAudioTracks().forEach((track) => peer.addTrack(track, microphone));

      peer.ontrack = ({ streams }) => {
        const [remoteStream] = streams;
        if (!remoteStream || !audioRef.current) return;
        audioRef.current.srcObject = remoteStream;
        void audioRef.current.play().catch(() => {
          // The call can continue; the next user gesture will let the browser resume audio.
        });
      };

      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "failed" && mountedRef.current && !endingRef.current) {
          generationRef.current += 1;
          cleanup();
          setError("音声接続が切れました。通信環境を確認して、もう一度お試しください。");
          setPhase("error");
        }
      };

      const dataChannel = peer.createDataChannel("oai-events");
      dataChannelRef.current = dataChannel;
      dataChannel.onmessage = handleRealtimeEvent;
      dataChannel.onclose = () => {
        if (!activeRef.current || endingRef.current || !mountedRef.current) return;
        generationRef.current += 1;
        cleanup();
        setError("音声接続が切れました。通信環境を確認して、もう一度お試しください。");
        setPhase("error");
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      const localSdp = peer.localDescription?.sdp;
      if (!localSdp) throw new Error("音声通話を準備できませんでした。もう一度お試しください。");

      const controller = new AbortController();
      requestAbortRef.current = controller;
      const response = await fetch(`/api/demo/realtime?personId=${encodeURIComponent(person.id)}`, {
        method: "POST",
        headers: await authorizedHeaders({ "Content-Type": "application/sdp" }),
        body: localSdp,
        signal: controller.signal,
      });
      requestAbortRef.current = null;
      if (!response.ok) throw new Error(responseError(response.status));
      if (!mountedRef.current || generation !== generationRef.current) return;

      const answerSdp = await response.text();
      if (!answerSdp.trim()) throw new Error("音声通話を準備できませんでした。もう一度お試しください。");
      await peer.setRemoteDescription({ type: "answer", sdp: answerSdp });
      await waitForDataChannel(dataChannel);
      if (!mountedRef.current || generation !== generationRef.current) return;

      // The server owns the complete session configuration. The client only starts
      // the first turn, so API keys, prompts, model names and UX parameters remain
      // centralized and can be adjusted without shipping browser code.
      dataChannel.send(JSON.stringify({ type: "response.create" }));

      startedAtRef.current = new Date().toISOString();
      activeRef.current = true;
      setPhase("active");
      elapsedTimerRef.current = window.setInterval(() => {
        const startedAt = startedAtRef.current;
        if (startedAt) setElapsedSeconds(Math.floor((Date.now() - Date.parse(startedAt)) / 1_000));
      }, 1_000);
      const serverLimitSeconds = Number(response.headers.get("X-Demo-Max-Duration-Seconds"));
      const maximumDuration = Number.isFinite(serverLimitSeconds) && serverLimitSeconds > 0
        ? Math.min(MAX_CALL_DURATION_MS, serverLimitSeconds * 1_000)
        : MAX_CALL_DURATION_MS;
      maximumTimerRef.current = window.setTimeout(() => {
        void finishCall();
      }, maximumDuration);
    } catch (caught) {
      cleanup();
      if (!mountedRef.current || (caught instanceof DOMException && caught.name === "AbortError")) return;
      setError(errorMessage(caught));
      setPhase("error");
    }
  }, [cleanup, finishCall, handleRealtimeEvent, person, phase, replaceTranscript]);

  const cancel = useCallback(() => {
    endingRef.current = true;
    generationRef.current += 1;
    cleanup();
    onCancel();
  }, [cleanup, onCancel]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      cleanup();
    };
  }, [cleanup]);

  useEffect(() => {
    const log = transcriptLogRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [transcript]);

  const busy = phase === "requesting_microphone" || phase === "connecting" || phase === "analyzing";
  const status =
    phase === "requesting_microphone"
      ? "マイクを確認しています"
      : phase === "connecting"
        ? "MIMORIAにつないでいます"
        : phase === "active"
          ? "会話中"
          : phase === "analyzing"
            ? "会話をレポートにまとめています"
            : phase === "complete"
              ? "レポートを更新しました"
              : phase === "error"
                ? "接続できませんでした"
                : "開始前";

  return (
    <section className={styles.experience} aria-labelledby="demo-call-title">
      <audio ref={audioRef} autoPlay className={styles.remoteAudio} />

      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>MIMORIA 会話デモ</p>
          <h2 id="demo-call-title">MIMORIAとの会話を体験</h2>
          <p>会話が終わると、この画面の「今日の様子」が新しい内容に更新されます。</p>
        </div>
        <button type="button" className={styles.closeButton} onClick={cancel}>
          <span aria-hidden="true">×</span>
          <span className={styles.visuallyHidden}>MIMORIA会話デモを閉じる</span>
        </button>
      </header>

      <div className={`${styles.callSurface} ${phase === "active" ? styles.isActive : ""}`}>
        <div className={styles.statusRow} aria-live="polite">
          <span className={styles.statusMark} aria-hidden="true"><i /><i /><i /></span>
          <div>
            <strong>{status}</strong>
            <small>{phase === "active" ? formatElapsed(elapsedSeconds) : "最大5分"}</small>
          </div>
        </div>

        {phase === "ready" ? (
          <div className={styles.readyCopy}>
            <p>開始するとマイクの確認が表示されます。普段の電話のように、そのまま話しかけてください。</p>
            <ul>
              <li>通話結果の要約と項目別の状態をデータベースへ保存します</li>
              <li>音声と会話全文は保存しません</li>
            </ul>
          </div>
        ) : null}

        {busy ? (
          <div className={styles.progress} role="status">
            <span aria-hidden="true" />
            <p>{status}</p>
          </div>
        ) : null}

        {phase === "active" ? (
          <div className={styles.livePanel}>
            <p className={styles.liveHint}><span aria-hidden="true" /> MIMORIAが話している途中でも、自然に話しかけられます。</p>
            <div ref={transcriptLogRef} className={styles.transcript} aria-live="polite" aria-label="会話の文字起こし">
              {transcript.length ? transcript.map((entry) => (
                <div key={entry.id} className={entry.speaker === "user" ? styles.userTurn : styles.assistantTurn}>
                  <small>{entry.speaker === "user" ? person.name : "MIMORIA"}</small>
                  <p>{entry.text}</p>
                </div>
              )) : <p className={styles.emptyTranscript}>MIMORIAからの最初の挨拶を待っています…</p>}
            </div>
          </div>
        ) : null}

        {phase === "error" && error ? (
          <div className={styles.errorMessage} role="alert">
            <strong>もう一度お試しください</strong>
            <p>{error}</p>
          </div>
        ) : null}
      </div>

      <footer className={styles.actions}>
        {phase === "ready" || phase === "error" ? (
          <button type="button" className={styles.primaryButton} onClick={() => void startCall()}>
            <span className={styles.phoneIcon} aria-hidden="true">☎</span>
            {phase === "error" ? "もう一度つなぐ" : "MIMORIAとの会話を始める"}
          </button>
        ) : null}
        {phase === "active" ? (
          <button type="button" className={styles.endButton} onClick={() => void finishCall()}>
            通話を終了して結果を見る
          </button>
        ) : null}
        {busy ? <button type="button" className={styles.secondaryButton} onClick={cancel}>中止する</button> : null}
      </footer>
    </section>
  );
}
