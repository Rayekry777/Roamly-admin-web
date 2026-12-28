import type { Evaluation } from "@/api/ai";

export function questionsOf(text: string) {
  const entries = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return entries.length > 0 &&
    entries.length <= 3 &&
    entries.every((q) => q.length <= 300)
    ? entries
    : [];
}

export function comparisonRows(report: Evaluation) {
  const sides =
    report.target === "BOTH" ? ["ACTIVE", "DRAFT"] : [report.target];
  return Array.from({ length: report.count }, (_, index) =>
    sides.map((side) => ({
      side,
      item: report.items?.find(
        (entry) => entry.caseIndex === index && entry.side === side,
      ),
    })),
  );
}

export const inProgress = (report?: Evaluation) =>
  report?.status === "RUNNING" || report?.status === "QUEUED";
