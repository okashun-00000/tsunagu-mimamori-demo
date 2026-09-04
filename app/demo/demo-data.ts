import type { CareStatus, DailyStateKey } from "../types/family-care";
import type { DemoCallPersonId } from "./demo-call-subjects";

export type DemoObservation = {
  label: string;
  summary: string;
  source: "self_reported" | "ai_observation";
};

export type DemoReport = {
  status: CareStatus;
  statusLabel: string;
  statusMessage: string;
  summary: string;
  insight: string;
  topics: string[];
  dailyState: Partial<Record<DailyStateKey, DemoObservation>>;
  durationSeconds: number;
};

export type DemoPerson = {
  id: DemoCallPersonId;
  name: string;
  fullName: string;
  relation: string;
  age: number;
  birthday: string;
  location: string;
  photo: string;
  canCall: boolean;
  profile: {
    interests: string[];
    favoriteTopics: string[];
    routines: string[];
    sharedMemories: string[];
  };
  report: DemoReport;
};

export const demoPeople: readonly DemoPerson[] = [
  {
    id: "kazuko",
    name: "春子さん",
    fullName: "佐藤 春子",
    relation: "母",
    age: 78,
    birthday: "1948年4月12日",
    location: "東京都世田谷区",
    photo: "/mother-profile.jpg",
    canCall: true,
    profile: {
      interests: ["庭の花", "散歩", "時代劇"],
      favoriteTopics: ["週末の公園", "娘から届いた写真", "近所の友人"],
      routines: ["午前中に散歩へ出かける", "近所へ買い物に行く", "庭の花へ水をやる"],
      sharedMemories: ["家族と公園へ花を見に行ったこと", "娘と一緒に作った煮物"],
    },
    report: {
      status: "normal",
      statusLabel: "普段通りです",
      statusMessage: "会話から、いつも通りの穏やかな様子が見られました。",
      summary: "体調は良く、週末は近所の公園へ行きたいと話していました。受け答えも明るく、普段通りの様子でした。",
      insight: "週の途中に膝の違和感について話していたため、公園へ行けたかと合わせて次回も自然に確認します。",
      topics: ["体調", "週末の公園", "膝の違和感"],
      dailyState: {
        meal: { label: "食事", summary: "食事は普段通り取れていると話していました", source: "self_reported" },
        activity: { label: "活動", summary: "週末は近所の公園へ行きたいそうです", source: "self_reported" },
        mood: { label: "気分", summary: "明るく落ち着いた様子が感じられました", source: "ai_observation" },
      },
      durationSeconds: 312,
    },
  },
  {
    id: "yuko",
    name: "正一さん",
    fullName: "鈴木 正一",
    relation: "父",
    age: 81,
    birthday: "1945年1月24日",
    location: "神奈川県横浜市",
    photo: "/shoichi-profile.png?v=1",
    canCall: true,
    profile: {
      interests: ["将棋", "散歩", "野球中継"],
      favoriteTopics: ["将棋番組", "近所の散歩", "昔の仕事"],
      routines: ["朝に新聞を読む", "近所を20分ほど散歩する"],
      sharedMemories: ["家族と初めて将棋を指したこと"],
    },
    report: {
      status: "urgent_review",
      statusLabel: "確認推奨",
      statusMessage: "食欲の低下が数日続き、だるさについても話していました。",
      summary: "食欲の低下が3日続き、今日はだるさもあると話していました。ご家族からの確認をおすすめします。",
      insight: "次回の会話では、食欲とだるさが続いているかを最優先で確認します。MIMORIAは医療診断を行いません。",
      topics: ["食欲", "だるさ", "睡眠"],
      dailyState: {
        meal: { label: "食事", summary: "食欲の低下が3日続いているそうです", source: "self_reported" },
        sleep: { label: "睡眠", summary: "前日まで眠りが浅かったと話していました", source: "self_reported" },
        physical_condition: { label: "体調", summary: "今日はだるさもあるそうです", source: "self_reported" },
      },
      durationSeconds: 238,
    },
  },
  {
    id: "toshio",
    name: "文子さん",
    fullName: "高橋 文子",
    relation: "母",
    age: 76,
    birthday: "1950年6月8日",
    location: "千葉県市川市",
    photo: "/yuko-profile.png?v=2",
    canCall: true,
    profile: {
      interests: ["喫茶店", "料理", "友人との外出"],
      favoriteTopics: ["来週の友人との約束", "魚料理", "近所の散歩"],
      routines: ["朝に洗濯などの家事をする", "体調が良い日は近所を散歩する"],
      sharedMemories: ["友人と通っていた昔の喫茶店"],
    },
    report: {
      status: "normal",
      statusLabel: "普段通りです",
      statusMessage: "体調は安定し、楽しみな予定について明るく話していました。",
      summary: "体調は安定し、来週の友人との約束を楽しみにしていると話していました。家事や食事も普段通りです。",
      insight: "週の前半に話していた頭の重さがぶり返していないか、次回も自然に確認します。",
      topics: ["体調", "友人との約束", "魚料理"],
      dailyState: {
        meal: { label: "食事", summary: "食事は普段通り取れていると話していました", source: "self_reported" },
        physical_condition: { label: "体調", summary: "体調は安定しているそうです", source: "self_reported" },
        mood: { label: "気分", summary: "友人との約束を楽しみにしている明るい様子でした", source: "ai_observation" },
      },
      durationSeconds: 184,
    },
  },
] as const;

export function demoDate(daysAgo: number, now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value ?? 0);
  const date = new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date;
}

export function formatDemoDate(date: Date, withYear = true): string {
  return new Intl.DateTimeFormat("ja-JP", {
    ...(withYear ? { year: "numeric" as const } : {}),
    month: "long",
    day: "numeric",
    timeZone: "Asia/Tokyo",
  }).format(date);
}

export function formatDemoDateTime(date: Date): string {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Tokyo",
  }).format(date);
}

export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}分${rest}秒`;
}
