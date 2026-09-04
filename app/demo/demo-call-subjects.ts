export const DEMO_CALL_PERSON_IDS = ["kazuko", "yuko", "toshio"] as const;

export type DemoCallPersonId = (typeof DEMO_CALL_PERSON_IDS)[number];

export type DemoCallSubject = {
  familyId: string;
  personId: string;
  displayName: string;
  fullName: string;
  age: number;
  interests: readonly string[];
  recentTopics: readonly string[];
  routines: readonly string[];
  fallbackPriorityTopic: string;
  openingQuestion: string;
};

export const DEMO_CALL_SUBJECTS: Readonly<Record<DemoCallPersonId, DemoCallSubject>> = {
  kazuko: {
    familyId: "10000000-0000-4000-8000-000000000101",
    personId: "30000000-0000-4000-8000-000000000101",
    displayName: "春子さん",
    fullName: "佐藤 春子",
    age: 78,
    interests: ["庭の花", "時代劇", "散歩"],
    recentTopics: ["週末の公園", "膝の違和感", "娘から届いた写真"],
    routines: ["庭の水やり", "近所への買い物", "午前中の散歩"],
    fallbackPriorityTopic: "週末に公園へ行けたかを聞き、膝の違和感が残っていないか自然に確認する",
    openingQuestion: "週末は公園へ行けましたか？",
  },
  yuko: {
    familyId: "10000000-0000-4000-8000-000000000102",
    personId: "30000000-0000-4000-8000-000000000102",
    displayName: "正一さん",
    fullName: "鈴木 正一",
    age: 81,
    interests: ["将棋", "散歩", "野球中継"],
    recentTopics: ["食欲の低下", "だるさ", "夜の眠り"],
    routines: ["朝の新聞", "近所の散歩", "将棋番組を見ること"],
    fallbackPriorityTopic: "食欲低下とだるさが今日も続いているか、まず負担なく確認する",
    openingQuestion: "今日は食欲とだるさの具合はいかがですか？",
  },
  toshio: {
    familyId: "10000000-0000-4000-8000-000000000103",
    personId: "30000000-0000-4000-8000-000000000103",
    displayName: "文子さん",
    fullName: "高橋 文子",
    age: 76,
    interests: ["喫茶店", "料理", "友人との外出"],
    recentTopics: ["頭の重さ", "食欲", "来週の友人との約束"],
    routines: ["朝の家事", "近所の散歩", "魚料理"],
    fallbackPriorityTopic: "頭の重さがぶり返していないか、体調が普段通りか自然に確認する",
    openingQuestion: "頭の重さはその後ぶり返していませんか？",
  },
};

export function isDemoCallPersonId(value: unknown): value is DemoCallPersonId {
  return typeof value === "string"
    && (DEMO_CALL_PERSON_IDS as readonly string[]).includes(value);
}

export function demoCallSubject(personId: DemoCallPersonId): DemoCallSubject {
  return DEMO_CALL_SUBJECTS[personId];
}
