"use client";

import { useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase-browser";
import styles from "./demo-part2.module.css";

const families = [
  { id: "10000000-0000-4000-8000-000000000101", name: "佐藤 春子", label: "安定ケース", tone: "normal", description: "1週間を通して食事・睡眠・外出・気分が安定しています。", timeline: "8/29〜9/4：普段通り" },
  { id: "10000000-0000-4000-8000-000000000102", name: "鈴木 正一", label: "確認推奨ケース", tone: "review", description: "後半に食欲低下とだるさが続き、家族への確認推奨が表示されます。", timeline: "8/29〜9/1：通常 → 9/2〜9/4：注意・確認推奨" },
  { id: "10000000-0000-4000-8000-000000000103", name: "高橋 文子", label: "回復ケース", tone: "recovery", description: "週の前半に変化があり、その後普段の状態へ戻る推移を確認できます。", timeline: "8/30〜9/1：注意 → 9/2〜9/4：回復" },
] as const;

type SwitchState = { familyId: string; status: "switching" | "success" | "error"; message?: string } | null;

export default function DemoPart2() {
  const [state, setState] = useState<SwitchState>(null);

  async function switchFamily(familyId: string) {
    setState({ familyId, status: "switching" });
    const supabase = getSupabaseBrowserClient();
    const result = supabase ? await supabase.auth.getSession() : null;
    const token = result?.data.session?.access_token;
    if (result?.error || !token) {
      setState({ familyId, status: "error", message: "ログイン状態を確認できませんでした。再ログインしてください。" });
      return;
    }
    try {
      const response = await fetch("/api/family/link", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ family_id: familyId }) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setState({ familyId, status: "success" });
    } catch {
      setState({ familyId, status: "error", message: "切り替えに失敗しました。DB設定と通信状態を確認してください。" });
    }
  }

  return <main className={styles.page}>
    <header className={styles.header}><div><span className={styles.badge}>PERSONAL DEMO</span><strong>MIMORIA</strong></div><a href="/">通常画面へ</a></header>
    <section className={styles.hero}><p>DEMO PART 2</p><h1>テストする家族を選択</h1><span>選んだFamily IDをログイン中のGoogleアカウントへ連携し、DBのデータを通常画面で確認します。</span></section>
    <section className={styles.grid} aria-label="テスト家族一覧">
      {families.map((family, index) => {
        const current = state?.familyId === family.id ? state : null;
        return <article className={`${styles.card} ${styles[family.tone]}`} key={family.id}>
          <div className={styles.cardTop}><span>CASE {index + 1}</span><b>{family.label}</b></div><h2>{family.name}</h2><p>{family.description}</p>
          <div className={styles.timeline}>{family.timeline}</div><dl><dt>Family ID</dt><dd>{family.id}</dd></dl>
          <button type="button" disabled={current?.status === "switching"} onClick={() => void switchFamily(family.id)}>{current?.status === "switching" ? "DBを切り替え中…" : current?.status === "success" ? "切り替えました" : "この家族で確認する"}</button>
          {current?.status === "success" ? <a className={styles.open} href="/">通常画面でDB反映を見る →</a> : null}
          {current?.status === "error" ? <p className={styles.error} role="alert">{current.message}</p> : null}
        </article>;
      })}
    </section>
    <aside className={styles.note}><strong>確認できること</strong><span>ホームの最新状態、通話要約、食事・睡眠・外出・気分、記録画面の約1週間分の推移</span></aside>
  </main>;
}
