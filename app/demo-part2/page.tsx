import type { Metadata } from "next";
import DemoPart2 from "./DemoPart2";

export const metadata: Metadata = { title: "Demo Part 2 | MIMORIA", description: "テスト用の家族データを切り替えて確認するページです。" };

export default function DemoPart2Page() {
  return <DemoPart2 />;
}
