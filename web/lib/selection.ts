import committed from "../../.performance/results.json";
import type { DecisionKind, Stage } from "../../src/validation/select.ts";

type Status = "pass" | "fail";
export type Run = {
  declared: string;
  agree: boolean;
  metrics: {
    corpus: number;
    frontierSelected: number;
    frontierCost: number;
    auditCost: number;
    frontierFailures: number;
    auditFailures: number;
  };
  detections: { id: string; stage: Stage; miss: string | null }[];
  decisions: { id: string; kind: DecisionKind; status: Status | null }[];
};
export type Campaign = {
  defect: string;
  tests: { id: string; status: Status; cost: number }[];
  runs: Run[];
};

/** The committed results that CI reproduces exactly. */
export const campaigns = committed as Campaign[];

export const defectLabels: Record<string, string> = {
  "cell-border": "Misses the next cell",
  "stale-move": "Forgets a move",
  none: "No bug",
};

export const changeLabels: Record<string, string> = {
  "grid.query": "Searching the cells",
  "grid.index": "Filing into cells",
  "ROADMAP.md": "Only a document",
};

export const reasons: Record<DecisionKind, string> = {
  mandatory: "Always runs",
  impacted: "Covers the change",
  "not-impacted": "Does not cover the change",
  dominated: "A broader test covers it",
  "diagnostic-only": "Only runs after a failure",
  "audit-only": "Only runs with every test",
  audit: "Every test runs",
};

export const stages: Record<Stage, string> = {
  frontier: "Now",
  diagnose: "After the first failure",
  audit: "Only when every test runs",
};

const number = new Intl.NumberFormat("en");

export function summarize({ metrics }: Run): string {
  const share = Math.round((metrics.frontierCost / metrics.auditCost) * 100);
  const work = `It runs ${metrics.frontierSelected} of ${metrics.corpus} tests and does ${share}% of the work, ${number.format(metrics.frontierCost)} of ${number.format(metrics.auditCost)} engine operations.`;
  if (metrics.auditFailures === 0) return `${work} No test fails, chosen or not.`;
  if (metrics.frontierFailures === 0) {
    return `${work} The bug gets through, because the change was described wrongly. ${metrics.auditFailures} skipped tests would have failed.`;
  }
  return `${work} The bug is found by ${metrics.frontierFailures} of them.`;
}

/** What the chosen tests are of all tests, in percent. */
export function shares({ metrics }: Run) {
  const share = (id: string, part: number, all: number, what: string) => ({
    id,
    label: `${number.format(part)} of ${number.format(all)} ${what}`,
    value: Math.round((part / all) * 100),
  });
  const { frontierSelected, corpus, frontierCost, auditCost } = metrics;
  return [
    share("tests", frontierSelected, corpus, "tests"),
    share("work", frontierCost, auditCost, "operations"),
    ...(metrics.auditFailures > 0
      ? [share("found", metrics.frontierFailures, metrics.auditFailures, "failing tests")]
      : []),
  ];
}
