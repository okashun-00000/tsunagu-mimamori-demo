import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, { headers: { accept: "text/html" } }),
    {
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

async function familySources() {
  const [app, mock, types] = await Promise.all([
    readFile(new URL("../app/App.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/data/family-home.mock.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/types/family-care.ts", import.meta.url), "utf8"),
  ]);
  return { app, mock, types, all: `${app}\n${mock}\n${types}` };
}

test("server-renders a privacy-safe loading state before account data is resolved", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<html[^>]*lang="ja"/i);
  assert.match(html, /<title>[^<]*MIMORIA[^<]*<\/title>/i);
  assert.match(html, /src="\/mimoria-brand\.png"/);
  assert.doesNotMatch(html, />Tsunagu</);
  assert.match(html, /見守り情報を読み込んでいます/);
  assert.match(html, /ログイン中のご家族に登録された情報を確認しています/);
  assert.doesNotMatch(html, /お母さん/);
  assert.doesNotMatch(html, /src="\/mother-profile\.jpg"/);
  assert.doesNotMatch(html, /\/_next\/image\?url=/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /color-scheme:light/);
  assert.match(html, /background-color:#f5f7f8/);
});

test("renders a dedicated Google registration and login screen", async () => {
  const response = await render("/login");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /Googleアカウントで/);
  assert.match(html, /<title>[^<]*MIMORIA[^<]*<\/title>/i);
  assert.match(html, /src="\/mimoria-brand\.png"/);
  assert.match(html, /Googleで登録・ログイン/);
  assert.match(html, /href="\/demo"/);
  assert.match(html, /デモを見る/);
  assert.match(html, /Googleログインなしで体験できます/);
  assert.match(html, /初めての方はGoogle認証の完了と同時にアカウントが作成/);
  assert.match(html, /Googleのパスワードは保存しません/);
});

test("renders the judge call demo with summary-only database persistence", async () => {
  const demoSourceUrls = [
    "../app/components/demo/DemoFamilyApp.tsx",
    "../app/components/demo/DemoCallExperience.tsx",
    "../app/components/demo/DemoRecordsView.tsx",
    "../app/LegacyExperience.tsx",
    "../app/conversation-data.ts",
    "../app/agent-ops-data.ts",
    "../app/components/ResolutionScreens.tsx",
    "../app/components/PhoneSimulator.tsx",
    "../app/components/MessageTrust.tsx",
    "../app/components/OperationsScreens.tsx",
    "../app/components/FamilyMemoryScreen.tsx",
    "../app/components/VoicePersonalityScreen.tsx",
    "../app/voice-personality-data.ts",
  ];
  const [response, ...demoSources] = await Promise.all([
    render("/demo"),
    ...demoSourceUrls.map((path) => readFile(new URL(path, import.meta.url), "utf8")),
  ]);

  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<title>[^<]*体験デモ[^<]*MIMORIA[^<]*<\/title>/i);
  assert.match(html, /<meta name="robots" content="noindex, nofollow"/i);
  assert.match(html, /体験デモ/);
  assert.match(html, /すべて仮データ/);
  assert.match(html, /佐藤 春子/);
  assert.match(html, /母.*78.*歳/s);
  assert.match(html, /鈴木 正一/);
  assert.match(html, /高橋 文子/);
  assert.match(html, /MIMORIAとの会話を体験できます/);

  const source = demoSources.join("\n");
  assert.match(source, /RTCPeerConnection/);
  assert.match(source, /\/api\/demo\/realtime/);
  assert.match(source, /\/api\/demo\/analyze/);
  assert.match(source, /\/api\/demo\/message/);
  assert.match(source, /sessionStorage/);
  assert.match(source, /conversation\.item\.added/);
  assert.match(source, /previous_item_id/);
  assert.match(source, /画面の一時表示を戻す/);
  assert.match(source, /通話結果の要約と項目別の状態はデータベースへ保存します/);
  assert.match(source, /音声と会話全文は保存しません/);
  assert.doesNotMatch(source, /データベースには保存しません/);
  assert.match(source, /MIMORIAに伝えてほしいこと/);
  assert.match(source, /次の通話でほかの話題より先に伝えます/);
  assert.match(source, /sessionStorage\.removeItem\(storageKey\(person\.id\)\)/);
  assert.match(source, /AUGUST_2026_RECORDS/);
  assert.match(source, /過去の記録/);
  assert.doesNotMatch(source, /localStorage|cookieStore|document\.cookie|indexedDB|XMLHttpRequest|sendBeacon|\/api\/internal\//i);
});

test("renders the unlinked authenticated PoC validation view without conversation text", async () => {
  const response = await render("/internal/poc-validation");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /MIMORIA PoC Validation/);
  assert.match(html, /独自の楽しさスコアも算出しません/);
  assert.match(html, /検証データを読み込んでいます/);
  assert.doesNotMatch(html, /private raw utterance/);
});

test("renders a safe OAuth callback waiting screen", async () => {
  const response = await render("/auth/callback?next=%2Frecords");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /ログインしています/);
  assert.match(html, /Googleアカウントを確認しています/);
});

test("uses PKCE, keeps OAuth on production, and rejects external return URLs", async () => {
  const [clientSource, callbackSource, navigationSource, loginSource] = await Promise.all([
    readFile(new URL("../app/lib/supabase-browser.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/auth/AuthCallbackScreen.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/auth-navigation.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/auth/GoogleLoginScreen.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(clientSource, /flowType:\s*"pkce"/);
  assert.match(callbackSource, /getSession\(\)/);
  assert.match(navigationSource, /https:\/\/tsunagu-mimamori\.vercel\.app/);
  assert.match(loginSource, /redirectTo:\s*oauthCallbackUrl\(returnPath\)/);
  assert.doesNotMatch(loginSource, /window\.location\.origin/);
  assert.match(navigationSource, /!value\.startsWith\("\/"\)/);
  assert.match(navigationSource, /value\.startsWith\("\/\/"\)/);
  assert.match(navigationSource, /value\.includes\("\\\\"\)/);
});

test("keeps the three-second hierarchy and source labels explicit", async () => {
  const { all } = await familySources();

  for (const label of [
    "今日のハイライト",
    "食事",
    "外出",
    "睡眠",
    "気分",
    "本人の会話より",
    "AIによる観察",
    "AIからの気づき",
    "会話の要約を読む",
  ]) {
    assert.match(all, new RegExp(label), `missing family home content: ${label}`);
  }
});

test("keeps attention status expressions legible on compact screens", async () => {
  const css = await readFile(new URL("../app/family-home.css", import.meta.url), "utf8");

  assert.match(
    css,
    /\.status-face\.status-attention \.status-mouth\{bottom:14px;width:30px;border-bottom-width:5px\}/,
  );
  assert.match(
    css,
    /\.status-face\.status-urgent_review \.status-mouth\{bottom:8px;width:30px;height:13px;border-top-width:5px\}/,
  );
});

test("exposes only the four family navigation destinations", async () => {
  const response = await render();
  const html = await response.text();

  for (const label of ["ホーム", "記録", "プロフィール", "設定"]) {
    assert.match(html, new RegExp(`>${label}<`), `missing navigation: ${label}`);
  }

  assert.doesNotMatch(html, /家族Inbox/);
  assert.doesNotMatch(html, /AI品質/);
});

test("defines the future API contract and all three status levels", async () => {
  const { types } = await familySources();

  for (const value of [
    "normal",
    "attention",
    "urgent_review",
    "ai_insight",
    "conversation_summary",
    "daily_state",
    "baseline_changes",
    "family_shareable_observations",
    "last_call",
  ]) {
    assert.match(types, new RegExp(value), `missing API contract field: ${value}`);
  }
});

test("loads the family home API and fails closed without demo data", async () => {
  const { app } = await familySources();
  assert.match(app, /fetch\("\/api\/family\/home"/);
  assert.match(app, /FAMILY_HOME_REFRESH_INTERVAL_MS = 5_000/);
  assert.match(app, /window\.setInterval/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /setReport\(payload\)/);
  assert.match(app, /ファミリーIDを入力してください/);
  assert.match(app, /fetch\("\/api\/family\/link"/);
  assert.match(app, /家族情報は表示していません/);
  assert.doesNotMatch(app, /familyHomeMock/);
  assert.doesNotMatch(app, /確認用のデモ表示に切り替えています/);
});

test("shows only existing Family Context responses in the Step 1 card", async () => {
  const component = await readFile(
    new URL("../app/components/family/FamilyConversationContextCard.tsx", import.meta.url),
    "utf8",
  );
  const css = await readFile(new URL("../app/family-home.css", import.meta.url), "utf8");

  assert.match(component, /item\.latest_response\s*\?/);
  assert.match(component, /あなたから/);
  assert.match(component, /MIMORIAとの会話で・本人の反応/);
  assert.match(component, /この話題を終了/);
  assert.match(component, /item\.usage_mode === "one_time"/);
  assert.match(component, /item\.expires_at/);
  assert.doesNotMatch(component, />削除</);
  assert.doesNotMatch(component, /MIMORIAが伝えました/);
  assert.match(css, /\.family-context-response/);
});

test("states privacy and non-medical boundaries without diagnosis claims", async () => {
  const { all } = await familySources();

  assert.match(all, /会話全文/);
  assert.match(all, /医療診断/);
  assert.match(all, /緊急通報/);
  assert.doesNotMatch(all, /認知症の可能性/);
  assert.doesNotMatch(all, /脳卒中の可能性/);
  assert.doesNotMatch(all, /うつ病の兆候/);
  assert.doesNotMatch(all, /異常なし/);
});

test("server-renders a privacy-safe records loading state without mock family data", async () => {
  const response = await render("/records");
  assert.equal(response.status, 200);
  const html = await response.text();

  for (const label of [
    "記録",
    "記録を読み込んでいます",
    "ログイン中のご家族に登録された記録を確認しています",
    "表示する月と日付",
    "前の月",
    "次の月",
  ]) {
    assert.match(html, new RegExp(label), `missing records content: ${label}`);
  }
  assert.doesNotMatch(html, /朝ごはんをしっかり食べた/);
  assert.doesNotMatch(html, /庭の手入れについて明るく/);
});

test("server-renders a privacy-safe profile loading state", async () => {
  const response = await render("/profile");
  assert.equal(response.status, 200);
  const html = await response.text();

  for (const label of [
    "プロフィール",
    "プロフィールを読み込んでいます",
    "ログイン中のご家族に登録された情報を確認しています",
  ]) {
    assert.match(html, new RegExp(label), `missing profile content: ${label}`);
  }
  assert.doesNotMatch(html, /家庭菜園|090-1234-5678|山田 和子/);
  assert.doesNotMatch(html, /src="\/mother-profile\.jpg"/);
});

test("profile loads and saves scoped API data without a production mock", async () => {
  const source = await readFile(
    new URL("../app/components/family/ProfileScreen.tsx", import.meta.url),
    "utf8",
  );

  assert.match(source, /fetch\("\/api\/family\/profile"/);
  assert.match(source, /method:\s*"PATCH"/);
  assert.match(source, /activeAuthUserId/);
  assert.match(source, /onAuthStateChange/);
  assert.match(source, /setProfile\(null\)/);
  assert.match(source, /見守り対象がまだ登録されていません/);
  assert.match(source, /プロフィール情報は表示していません/);
  assert.match(source, /まだ登録されていません/);
  assert.match(source, /保存中…/);
  assert.match(source, /プロフィールを保存しました/);
  assert.match(source, /保存できませんでした/);
  assert.match(source, /AIだけが記憶している内容は、この画面でも取得・表示・更新しません/);
  assert.doesNotMatch(source, /familyProfileMock/);
});

test("renders a privacy-safe settings loading state before account data is resolved", async () => {
  const response = await render("/settings");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /設定を読み込んでいます/);
  assert.match(html, /ログイン中のご家族に登録された設定を確認しています/);
  assert.doesNotMatch(html, /週3回/);
  assert.doesNotMatch(html, /familySettingsMock/);
});

test("links all four family screens through the shared navigation", async () => {
  for (const [pathname, currentLabel] of [
    ["/", "ホーム"],
    ["/records", "記録"],
    ["/profile", "プロフィール"],
    ["/settings", "設定"],
  ]) {
    const response = await render(pathname);
    const html = await response.text();
    assert.match(html, new RegExp(`href="${pathname}"[^>]*aria-current="page"`), `missing active navigation for ${currentLabel}`);
    for (const href of ["/", "/records", "/profile", "/settings"]) {
      assert.match(html, new RegExp(`href="${href}"`), `missing navigation href ${href}`);
    }
  }
});
