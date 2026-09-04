"use client";

import { useMemo, useState } from "react";
import {
  demoDate,
  formatDemoDate,
  formatDuration,
  type DemoPerson,
  type DemoReport,
} from "../../demo/demo-data";
import { DemoStatusFace } from "./DemoVisuals";

const TOKYO_TIME_ZONE = "Asia/Tokyo";
const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const;

type DemoRecordEntry = {
  date: Date;
  report: DemoReport;
  title: string;
};

type HistoricSeed = readonly [
  day: number,
  status: DemoReport["status"],
  durationSeconds: number,
  summary: string,
];

const AUGUST_2026_RECORDS: Record<DemoPerson["id"], readonly HistoricSeed[]> = {
  kazuko: [
    [3, "normal", 288, "朝食をしっかり摂り、庭の水やりを日課にしていると話していました。声の調子も普段通りでした。"],
    [5, "normal", 315, "買い物に出かけたことを楽しそうに話していました。体調について気になる話はありませんでした。"],
    [7, "normal", 292, "散歩に出かけたことを話し、笑い声も聞かれました。普段通りの様子です。"],
    [10, "normal", 306, "庭の野菜が育っている様子を嬉しそうに話していました。体調に変わりはないとのことでした。"],
    [12, "normal", 280, "好きな演歌番組を見たことを楽しそうに話していました。体調に変わりはありませんでした。"],
    [14, "normal", 330, "孫からの電話が嬉しかったと話していました。体調について気になる様子はありませんでした。"],
    [17, "normal", 295, "庭の手入れをしたことを話していました。体調に変わりはありませんでした。"],
    [19, "attention", 310, "暑さで食欲が少し落ち、外出も控えたと話していました。普段より少し疲れた様子でした。"],
    [21, "normal", 298, "涼しくなってきたので散歩に出かけたと話していました。食欲も戻り、いつも通りの様子でした。"],
    [24, "normal", 302, "庭の草取りをしたことを話していました。体調に変わりはありませんでした。"],
    [26, "normal", 285, "買い物の予定を考えていると話していました。体調に変わりはありませんでした。"],
    [28, "normal", 300, "散歩に出かけたことを話していました。声も明るく、いつも通りの様子でした。"],
    [31, "normal", 290, "来月の庭の計画を楽しそうに話していました。体調に変わりはありませんでした。"],
  ],
  yuko: [
    [3, "attention", 270, "朝の食欲が少なめで、家で静かに過ごしたと話していました。受け答えは落ち着いていました。"],
    [5, "normal", 308, "朝食をしっかり摂り、テレビの話を楽しそうにしていました。体調も落ち着いていました。"],
    [7, "attention", 282, "寝つきにくい夜が続いていると話していました。日中は横になって過ごすことが多いとのことでした。"],
    [10, "attention", 300, "食欲が少し戻らない様子ですが、受け答えは落ち着いていました。"],
    [12, "normal", 295, "散歩に出かけたことを楽しそうに話していました。食欲も戻ってきたようです。"],
    [14, "attention", 278, "食欲がまた少し控えめで、静かに過ごしたと話していました。"],
    [17, "attention", 312, "睡眠が浅い日が続いているようです。日中は無理をせず休んでいるとのことでした。"],
    [19, "attention", 290, "食欲の低下がしばらく続いているようです。体調について引き続き注意して見ていきます。"],
    [21, "attention", 286, "食欲は少しずつ戻ってきているようですが、まだ本調子ではない様子です。"],
    [24, "attention", 305, "食欲が戻ってきており、少し散歩もできたと話していました。回復傾向が見られます。"],
    [26, "normal", 299, "友人との電話を楽しそうに話していました。体調もすっかり落ち着いた様子です。"],
    [28, "attention", 280, "食欲に多少の波がありますが、受け答えは落ち着いています。"],
    [31, "attention", 288, "睡眠と食欲について、普段と少し違う様子がまだ見られます。引き続き注意して見ていきます。"],
  ],
  toshio: [
    [3, "normal", 260, "軽い体操をしたことを話していました。体調について気になる様子はありませんでした。"],
    [5, "normal", 275, "縁側でゆっくり過ごしたと話していました。体調に変わりはありませんでした。"],
    [7, "attention", 290, "立ち上がる際に軽いふらつきがあったと話していました。念のため様子を見ています。"],
    [10, "normal", 255, "体調は落ち着いており、ふらつきの話も出ませんでした。"],
    [12, "attention", 280, "昼食の量が少し減り、午後は休んで過ごしたと話していました。"],
    [14, "attention", 298, "昼食が遅れがちで、立ち上がる際のふらつきも続いています。"],
    [17, "attention", 284, "ふらつきが数日続いています。引き続き注意して見ていきます。"],
    [19, "attention", 276, "食欲の低下とふらつきが続いており、少し心配な様子です。"],
    [21, "attention", 292, "ふらつきが強くなってきているようです。体調について引き続き注意が必要です。"],
    [24, "urgent_review", 320, "ふらつきが強く、食欲もかなり落ちています。確認をおすすめします。"],
    [26, "attention", 288, "食欲、ふらつきともに少し落ち着いてきた様子です。引き続き注意して見ていきます。"],
    [28, "urgent_review", 308, "昼食を食べられず、立ち上がる際のふらつきも強い状態が続いています。確認をおすすめします。"],
    [31, "urgent_review", 312, "体が重く感じることと、立ち上がり時のふらつきについて話していました。"],
  ],
};

const STATUS_COPY: Record<DemoReport["status"], Pick<DemoReport, "statusLabel" | "statusMessage">> = {
  normal: {
    statusLabel: "普段通りです",
    statusMessage: "会話から、いつも通りの穏やかな様子が見られました。",
  },
  attention: {
    statusLabel: "少し気になる変化",
    statusMessage: "普段と少し違う話があり、次回も自然に様子を確認します。",
  },
  urgent_review: {
    statusLabel: "確認推奨",
    statusMessage: "体調について気になる話があり、ご家族による確認をおすすめします。",
  },
};

function historicalRecords(person: DemoPerson): DemoRecordEntry[] {
  return AUGUST_2026_RECORDS[person.id].map(([day, status, durationSeconds, summary]) => ({
    date: new Date(Date.UTC(2026, 7, day)),
    title: "定期コール",
    report: {
      ...person.report,
      status,
      ...STATUS_COPY[status],
      summary,
      insight: STATUS_COPY[status].statusMessage,
      durationSeconds,
    },
  })).reverse();
}

function calendarDate(date: Date): Date {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: TOKYO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
}

function addCalendarDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + amount);
  return next;
}

function dateKey(date: Date): string {
  const normalized = calendarDate(date);
  return [
    normalized.getUTCFullYear(),
    String(normalized.getUTCMonth() + 1).padStart(2, "0"),
    String(normalized.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function RecordCard({ entry, selected }: { entry: DemoRecordEntry; selected: boolean }) {
  return (
    <article className={`demo-record-card status-${entry.report.status}${selected ? " is-selected" : ""}`}>
      <div className="demo-record-date"><span>{formatDemoDate(entry.date)}</span><small>{entry.title}</small></div>
      <div className="demo-record-main"><DemoStatusFace report={entry.report} small /><div><span>{entry.report.statusLabel}</span><h2>{entry.report.summary}</h2><p>{formatDuration(entry.report.durationSeconds)}の会話・{entry.report.topics.join("、")}</p></div></div>
      <details><summary>記録の詳細を見る <span>＋</span></summary><div className="demo-record-detail"><p>{entry.report.insight}</p>{Object.entries(entry.report.dailyState).map(([key, item]) => item ? <div key={key}><strong>{item.label}</strong><span>{item.summary}</span></div> : null)}</div></details>
    </article>
  );
}

export default function DemoRecordsView({
  person,
  report,
  hasFreshReport,
}: {
  person: DemoPerson;
  report: DemoReport;
  hasFreshReport: boolean;
}) {
  const records = useMemo<DemoRecordEntry[]>(() => hasFreshReport ? [
    { report, date: demoDate(0), title: "MIMORIAとの会話で更新" },
    { report: person.report, date: demoDate(1), title: "前回の記録" },
    ...historicalRecords(person),
  ] : [
    { report: person.report, date: demoDate(1), title: "前回の記録" },
    ...historicalRecords(person),
  ], [hasFreshReport, person, report]);
  const initialDate = useMemo(() => calendarDate(records[0].date), [records]);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [weekStart, setWeekStart] = useState(() => addCalendarDays(initialDate, -initialDate.getUTCDay()));
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index)), [weekStart]);
  const recordsByDate = useMemo(() => new Map(records.map((entry) => [dateKey(entry.date), entry])), [records]);

  function shiftWeek(amount: number) {
    setWeekStart((current) => addCalendarDays(current, amount * 7));
    setSelectedDate((current) => addCalendarDays(current, amount * 7));
  }

  return (
    <>
      <header className="family-page-heading"><span className="demo-page-kicker">CONVERSATION HISTORY</span><h1>会話の記録</h1><p>{person.name}との会話から共有された、日々の様子です。</p></header>
      <section className="calendar-strip" aria-label="表示する週と日付">
        <div className="calendar-month">
          <button type="button" aria-label="前の週" onClick={() => shiftWeek(-1)}>‹</button>
          <strong>{selectedDate.getUTCFullYear()}年{selectedDate.getUTCMonth() + 1}月</strong>
          <button type="button" aria-label="次の週" onClick={() => shiftWeek(1)}>›</button>
        </div>
        <div className="calendar-days calendar-days-month">
          {weekDays.map((date) => {
            const key = dateKey(date);
            const selected = key === dateKey(selectedDate);
            return <button type="button" key={key} className={`${selected ? "is-selected" : ""} ${recordsByDate.has(key) ? "has-record" : ""}`.trim()} aria-pressed={selected} onClick={() => setSelectedDate(date)}><small>{WEEKDAY_LABELS[date.getUTCDay()]}</small><b>{date.getUTCDate()}</b></button>;
          })}
        </div>
      </section>
      <section className="demo-history-index" aria-labelledby="demo-history-heading">
        <div className="demo-history-heading">
          <div><span>CALL LOG</span><h2 id="demo-history-heading">過去の記録</h2></div>
          <strong>{records.length}件</strong>
        </div>
        <div className="demo-record-timeline">
          {records.map((entry) => (
            <RecordCard
              entry={entry}
              key={`${person.id}-${dateKey(entry.date)}`}
              selected={dateKey(entry.date) === dateKey(selectedDate)}
            />
          ))}
        </div>
      </section>
    </>
  );
}
