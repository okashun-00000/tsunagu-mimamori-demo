"use client";

import { useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase-browser";
import styles from "./demo-part2.module.css";

const testFamilies = [
  { id: "10000000-0000-4000-8000-000000000101", name: "佐藤 春子", scenario: "1週間安定" },
  { id: "10000000-0000-4000-8000-000000000102", name: "鈴木 正一", scenario: "後半に注意・確認推奨" },
  { id: "10000000-0000-4000-8000-000000000103", name: "高橋 文子", scenario: "注意状態から回復" },
] as const;

type Action = "idle" | "linking" | "linked" | "leaving" | "error";

export default function DemoPart2() {
  const [familyId, setFamilyId] = useState("");
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [action, setAction] = useState<Action>("idle");
  const [message, setMessage] = useState("");
  const linkedFamily = testFamilies.find((family) => family.id === linkedId);

  async function accessToken() {
    const result = await getSupabaseBrowserClient()?.auth.getSession();
    return result?.data.session?.access_token ?? null;
  }

  async function linkFamily() {
    setAction("linking");
    setMessage("");
    const token = await accessToken();
    if (!token) {
      setAction("error");
      setMessage("DBと連携するにはGoogleログインが必要です。下のログインボタンから続けてください。");
      return;
    }
    const response = await fetch("/api/family/link", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ family_id: familyId.trim() }),
    });
    if (!response.ok) {
      setAction("error");
      setMessage(response.status === 404 ? "該当するFamily IDがDBにありません。" : "連携できませんでした。Family IDを確認してください。");
      return;
    }
    setLinkedId(familyId.trim());
    setAction("linked");
  }

  async function leaveFamily() {
    if (!window.confirm("現在の家族から退出しますか？テストデータ本体は削除されません。")) return;
    setAction("leaving");
    setMessage("");
    const token = await accessToken();
    if (!token) {
      setAction("error");
      setMessage("ログイン状態を確認できません。");
      return;
    }
    const response = await fetch("/api/family/link", { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      setAction("error");
      setMessage("退出できませんでした。もう一度お試しください。");
      return;
    }
    setLinkedId(null);
    setFamilyId("");
    setAction("idle");
    setMessage("家族から退出しました。別のFamily IDを入力できます。");
  }

  return <main className={styles.page}>
    <header className={styles.header}><div><span>PERSONAL DEMO</span><strong>MIMORIA</strong></div><a href="/">通常画面へ</a></header>
    <section className={styles.hero}><p>DEMO PART 2</p><h1>Family IDを入力して切り替える</h1><span>下のテスト用IDをコピーして入力してください。連携先は何度でも変更できます。</span></section>
    <section className={styles.panel}>
      {linkedId ? <div className={styles.linked}>
        <span>現在連携中</span><h2>{linkedFamily?.name ?? "登録済み家族"}</h2><code>{linkedId}</code>
        <div className={styles.actions}><a href="/">通常画面でDB反映を見る</a><button type="button" onClick={() => { setLinkedId(null); setFamilyId(""); setAction("idle"); setMessage(""); }}>Family IDを再入力</button><button type="button" className={styles.leave} disabled={action === "leaving"} onClick={() => void leaveFamily()}>{action === "leaving" ? "退出中…" : "この家族から退出"}</button></div>
      </div> : <form onSubmit={(event) => { event.preventDefault(); void linkFamily(); }}>
        <label htmlFor="family-id">Family ID</label><div><input id="family-id" value={familyId} onChange={(event) => setFamilyId(event.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" autoComplete="off" required/><button disabled={action === "linking"}>{action === "linking" ? "連携中…" : "入力したIDで連携"}</button></div>
      </form>}
      {message ? <p className={action === "error" ? styles.error : styles.message} role="status">{message}</p> : null}
      {action === "error" && message.includes("Googleログイン") ? <a href="/login?next=%2Fdemo-part2" style={{ display: "inline-flex", marginTop: 12, minHeight: 46, padding: "8px 16px", alignItems: "center", borderRadius: 12, background: "#244f7d", color: "#fff", fontWeight: 800, textDecoration: "none" }}>Googleアカウントでログインする</a> : null}
    </section>
    <section className={styles.ids}><h2>コピー用テストFamily ID</h2><p>ここで選んでも自動連携はされません。IDをコピーして上の入力欄へ貼り付けます。</p>{testFamilies.map((family) => <article key={family.id}><div><strong>{family.name}</strong><span>{family.scenario}</span><code>{family.id}</code></div><button type="button" onClick={() => { setFamilyId(family.id); setLinkedId(null); setAction("idle"); setMessage("入力欄へセットしました。内容を確認して連携ボタンを押してください。"); void navigator.clipboard.writeText(family.id); }}>IDをコピーして入力欄へ</button></article>)}</section>
  </main>;
}
