import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { CORPUS } from "../src/validation/corpus.ts";
import type { Subject } from "../src/validation/model.ts";
import { audit, compare, corpusProblems, diagnose, frontier, resolveChanges, runOne, selectFrontier } from "../src/validation/select.ts";
import { GridWorld, ReferenceWorld } from "../src/world/backends.ts";
import { BrokenGridWorld } from "./fixtures/broken-grid.ts";
import { StaleMoveGridWorld } from "./fixtures/stale-move-grid.ts";

// AUDIT runs the whole corpus (seconds); several tests here run it.
setDefaultTimeout(60_000);

const clean: Subject = { reference: (c) => new ReferenceWorld(c), grid: (c) => new GridWorld(c) };
const brokenSpan: Subject = { ...clean, grid: (c) => new BrokenGridWorld(c) };
const staleMove: Subject = { ...clean, grid: (c) => new StaleMoveGridWorld(c) };
const lab = (subject: Subject) => ({ corpus: CORPUS, subject });
const ran = (decisions: { id: string; run: boolean }[]) => decisions.filter((d) => d.run).map((d) => d.id);

// Every corpus entry is an ordinary, independently runnable test on the real engine.
describe("corpus on the clean engine", () => {
  test.each(CORPUS.map((t) => t.id))("%s", (id) => {
    expect(runOne(CORPUS.find((t) => t.id === id)!, clean)).toEqual({ status: "pass" });
  });
});

test("corpus metadata is well-formed and about 30 tests", () => {
  expect(corpusProblems(CORPUS)).toEqual([]);
  expect(CORPUS.length).toBeGreaterThanOrEqual(25);
  expect(new Set(CORPUS.map((t) => t.level))).toEqual(new Set(["unit", "integration", "e2e"]));
});

test("corpusProblems reports unknown references and dominance cycles", () => {
  const t = (id: string, dominates: string[]) => ({ ...CORPUS[0]!, id, dominates, diagnoses: [] });
  expect(corpusProblems([t("a", ["b"]), t("b", ["a", "zzz"])])).toEqual(["a: dominance cycle", "b: unknown test zzz", "b: dominance cycle"]);
});

test("change inputs resolve from components and repo paths", () => {
  expect(resolveChanges(["src/world/oracle.ts"])).toEqual(["oracle", "fingerprint"]);
  expect(resolveChanges(["ROADMAP.md", ".github/workflows/ci.yml"])).toEqual([]);
  expect(resolveChanges(["grid.query", "src/cli.ts"])).toEqual(["grid.query", "cli"]);
  expect(resolveChanges(["package.json"]).length).toBe(15); // unmapped: conservative
  expect(() => resolveChanges(["grid"])).toThrow("unknown component");
});

describe("FRONTIER", () => {
  test("is deterministic and independent of input order", () => {
    const a = selectFrontier(CORPUS, resolveChanges(["grid.query", "command.tick"]));
    const b = selectFrontier(CORPUS, resolveChanges(["command.tick", "grid.query"]));
    expect(a).toEqual(b);
  });

  test("selects mandatory + impacted evidence and drops dominated tests with reasons", () => {
    const d = selectFrontier(CORPUS, ["grid.query"]);
    expect(ran(d)).toEqual([
      "oracle.insert-validation", "fingerprint.canonical", "grid.neighbors-cell-border", "grid.neighbors-after-move",
      "grid.contacts-cell-border",
      "traces.seeded-deterministic", "e2e.experiment",
    ]);
    const reason = (id: string) => d.find((x) => x.id === id)!.reason;
    expect(reason("oracle.insert-validation")).toBe("mandatory");
    expect(reason("oracle.query-order")).toBe("not impacted");
    expect(reason("integration.seeded.grid")).toBe("impacted by grid.query; dominated by e2e.experiment");
    expect(reason("stress.long-seeded")).toBe("impacted (grid.query) but audit-only");
    expect(reason("diagnostic.grid-query-sweep")).toBe("impacted (grid.query) but diagnostic-only");
  });

  test("a change with no impact runs only mandatory evidence", () => {
    expect(ran(selectFrontier(CORPUS, resolveChanges(["ROADMAP.md"])))).toEqual([
      "oracle.insert-validation", "fingerprint.canonical", "traces.seeded-deterministic",
    ]);
  });
});

test("every test gets a decision and reason in FRONTIER and AUDIT reports", () => {
  for (const r of [frontier(lab(clean), ["command.move"]), audit(lab(clean))]) {
    expect(r.decisions.map((d) => d.id)).toEqual(CORPUS.map((t) => t.id));
    expect(r.decisions.every((d) => d.reason.length > 0)).toBe(true);
    expect(r.failures).toEqual([]);
  }
});

describe("FRONTIER vs AUDIT on injected defects", () => {
  const auditBroken = audit(lab(brokenSpan));

  test("AUDIT finds the cross-cell query defect", () => {
    expect(auditBroken.failures).toContain("grid.neighbors-cell-border");
    expect(auditBroken.failures).toContain("e2e.experiment");
    expect(auditBroken.failures).not.toContain("oracle.query-order");
  });

  test("an accurately declared change: FRONTIER catches it and agrees with AUDIT", () => {
    const c = compare(CORPUS, frontier(lab(brokenSpan), ["grid.query"]), auditBroken);
    expect(c.missed).toEqual([]);
    expect(c.agree).toBe(true);
    expect(c.frontierRan).toBeLessThan(c.auditRan);
    expect(c.covered).toContainEqual({ id: "integration.seeded.grid", via: "e2e.experiment" });
  });

  test("a wrongly declared change: the comparison reports every selector miss", () => {
    const c = compare(CORPUS, frontier(lab(brokenSpan), ["ROADMAP.md"]), auditBroken);
    expect(c.agree).toBe(false);
    expect(c.frontierFailures).toEqual([]);
    expect(c.deferred).toEqual(["stress.long-seeded"]);
    expect(c.missed.map((m) => m.id)).toEqual(auditBroken.failures.filter((id) => id !== "stress.long-seeded"));
    expect(c.missed.find((m) => m.id === "e2e.experiment")!.reason).toBe("not impacted");
  });

  test("stale grid index after move is caught by a grid.index change", () => {
    const c = compare(CORPUS, frontier(lab(staleMove), ["grid.index"]), audit(lab(staleMove)));
    expect(c.frontierFailures).toContain("grid.neighbors-after-move");
    expect(c.agree).toBe(true);
  });
});

describe("DIAGNOSE", () => {
  test("expands a failed e2e test into the narrow cross-cell ratchets", () => {
    const d = diagnose(lab(brokenSpan), "e2e.experiment");
    expect(d.reproduced).toBe(true);
    const failed = d.expansions.filter((e) => e.status === "fail").map((e) => e.id);
    expect(failed).toContain("integration.seeded.grid");
    expect(failed).toContain("diagnostic.first-divergence");
    expect(d.narrowest[0]).toBe("grid.contacts-cell-border");
    expect(d.narrowest).toContain("grid.neighbors-cell-border");
    expect(d.narrowest).not.toContain("e2e.experiment");
    expect(d.expansions.find((e) => e.id === "integration.seeded.grid")).toMatchObject({ from: "e2e.experiment", reason: "dominated" });
  });

  test("localizes a stale-move defect to the move ratchet", () => {
    expect(diagnose(lab(staleMove), "e2e.experiment").narrowest).toContain("grid.neighbors-after-move");
  });

  test("is reproducible and does not expand a passing test", () => {
    expect(diagnose(lab(brokenSpan), "e2e.experiment")).toEqual(diagnose(lab(brokenSpan), "e2e.experiment"));
    expect(diagnose(lab(clean), "e2e.experiment")).toEqual({ failed: "e2e.experiment", reproduced: false, expansions: [], narrowest: [] });
  });
});
