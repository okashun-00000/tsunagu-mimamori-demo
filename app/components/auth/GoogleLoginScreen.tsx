"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { oauthCallbackUrl, safeReturnPath } from "../../lib/auth-navigation";
import { getSupabaseBrowserClient } from "../../lib/supabase-browser";
import { MimoriaLogo } from "../family/FamilyChrome";

function loginErrorMessage(code: string | null) {
  if (code === "oauth") return "Googleログインを完了できませんでした。もう一度お試しください。";
  if (code === "access_denied") return "Googleログインがキャンセルされました。";
  return "";
}

export function GoogleLoginScreen() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const returnPath = useMemo(() => {
    if (typeof window === "undefined") return "/";
    return safeReturnPath(new URLSearchParams(window.location.search).get("next"));
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialError = loginErrorMessage(params.get("error"));
    if (initialError) queueMicrotask(() => setErrorMessage(initialError));

    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    if (params.get("logout") === "1") {
      setIsSubmitting(true);
      void supabase.auth.signOut({ scope: "local" }).then(({ error }) => {
        if (error) setErrorMessage("ログアウトを完了できませんでした。もう一度お試しください。");
        window.history.replaceState(null, "", "/login");
        setIsSubmitting(false);
      });
      return;
    }
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) window.location.replace(returnPath);
    });
  }, [returnPath]);

  async function continueWithGoogle() {
    setErrorMessage("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMessage("ログイン設定がまだ完了していません。管理者にお問い合わせください。");
      return;
    }

    setIsSubmitting(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: oauthCallbackUrl(returnPath),
      },
    });

    if (error) {
      setErrorMessage("Googleログインを開始できませんでした。時間をおいて再度お試しください。");
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <Link className="login-brand" href="/" aria-label="MIMORIA ホーム">
          <MimoriaLogo variant="login" />
        </Link>

        <p className="login-eyebrow">家族の見守りを、もっと身近に</p>
        <h1 id="login-title">Googleアカウントで<br />はじめましょう</h1>
        <p className="login-description">
          アカウントを登録すると、ご家族の今日の様子や通話の記録を安全に確認できます。
        </p>

        {errorMessage ? <p className="login-error" role="alert">{errorMessage}</p> : null}

        <button
          className="google-login-button"
          type="button"
          onClick={() => void continueWithGoogle()}
          disabled={isSubmitting}
        >
          <span className="google-symbol" aria-hidden="true">G</span>
          <span>{isSubmitting ? "Googleへ移動しています…" : "Googleで登録・ログイン"}</span>
        </button>

        <a className="demo-login-link" href="/demo">
          <span>デモを見る</span>
          <small>Googleログインなしで体験できます</small>
        </a>

        <p className="login-note">
          初めての方はGoogle認証の完了と同時にアカウントが作成されます。
          続行すると、利用規約とプライバシーポリシーに同意したものとみなされます。
        </p>

        <div className="login-trust-points" aria-label="安心して利用できる理由">
          <span><b aria-hidden="true">✓</b> パスワードの新規作成は不要</span>
          <span><b aria-hidden="true">✓</b> Googleのパスワードは保存しません</span>
        </div>
      </section>
    </main>
  );
}
