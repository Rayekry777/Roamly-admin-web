import { describe, expect, it } from "vitest";
import {
  comparisonRows,
  questionsOf,
  inProgress,
} from "../src/utils/evaluation";
import type { Evaluation } from "../src/api/ai";

describe("Agent 评测", () => {
  it("过滤空行并限制每批大小", () => {
    expect(questionsOf(" 西安 \r\n\n 杭州 ")).toEqual(["西安", "杭州"]);
    expect(questionsOf("a\nb\nc\nd")).toEqual([]);
    expect(questionsOf("问".repeat(301))).toEqual([]);
  });
  it("迟到的版本结果不会覆盖另一题", () => {
    const report = {
      status: "RUNNING",
      count: 2,
      target: "BOTH",
      items: [
        { caseIndex: 1, side: "DRAFT" },
        { caseIndex: 0, side: "ACTIVE" },
      ],
    } as Evaluation;
    const rows = comparisonRows(report);
    expect(rows[0]?.[1]?.item).toBeUndefined();
    expect(rows[1]?.[1]?.item).toEqual(report.items?.[0]);
    expect(inProgress(report)).toBe(true);
    expect(inProgress({ ...report, status: "CANCELLED" })).toBe(false);
  });
});
