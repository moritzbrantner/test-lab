import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { CORPUS } from "../src/validation/corpus.ts";
import type { Component, EvidenceTest, Subject } from "../src/validation/model.ts";
import { checkRegressions, regressionFromComparison, SELECTOR_REGRESSIONS } from "../src/validation/regressions.ts";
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
    expect(runOne(CORPUS.find((t) => t.id === id)!, clean).status).toBe("pass");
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
    expect(c.agree).toBe(true);
    expect(c.metrics.blockingSelectorFailures).toBe(0);
    expect(c.metrics.frontierSelected).toBeLessThan(c.metrics.corpus);
    expect(c.metrics.frontierCost).toBeLessThan(c.metrics.auditCost);
    expect(c.detections).toContainEqual({ id: "integration.seeded.grid", stage: "diagnose", via: "e2e.experiment" });
    expect(c.detections.find((d) => d.id === "grid.neighbors-cell-border")).toEqual({ id: "grid.neighbors-cell-border", stage: "frontier" });
    // Audit-only stress evidence is deferred by policy, not a blocking selector failure.
    expect(c.detections.find((d) => d.id === "stress.long-seeded")!.selector).toMatchObject({ class: "unique-oracle-information", blocking: false });
  });

  test("a wrongly declared change: every audit-only failure is an implementation and a selector failure", () => {
    const c = compare(CORPUS, frontier(lab(brokenSpan), ["ROADMAP.md"]), auditBroken, ["grid.query"]);
    expect(c.agree).toBe(false);
    expect(c.frontierFailures).toEqual([]);
    expect(c.detections.map((d) => d.id)).toEqual(auditBroken.failures);
    expect(c.detections.every((d) => d.stage === "audit" && d.implementation?.test === d.id && d.selector?.blocking)).toBe(true);
    expect(c.metrics.detectedOnlyByAudit).toBe(auditBroken.failures.length);
    const cls = (id: string) => c.detections.find((d) => d.id === id)!.selector!.class;
    expect(cls("grid.neighbors-cell-border")).toBe("undeclared-change");
    expect(cls("integration.lifecycle")).toBe("undeclared-change");
    expect(cls("stress.long-seeded")).toBe("undeclared-change");
    expect(c.detections.find((d) => d.id === "e2e.experiment")!.implementation!.message).toContain("violations");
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
    const d = diagnose(lab(clean), "e2e.experiment");
    expect(d).toMatchObject({ failed: "e2e.experiment", reproduced: false, expansions: [], narrowest: [] });
    expect(d.cost).toBeGreaterThan(0);
  });
});

describe("observable selection", () => {
  test("FRONTIER decisions carry a kind, impacted components and dominators", () => {
    const d = selectFrontier(CORPUS, ["grid.query"]);
    const by = (id: string) => d.find((x) => x.id === id)!;
    expect(by("oracle.insert-validation")).toEqual({ id: "oracle.insert-validation", run: true, kind: "mandatory", reason: "mandatory" });
    expect(by("integration.seeded.grid")).toMatchObject({ kind: "dominated", impactedBy: ["grid.query"], dominatedBy: ["e2e.experiment"] });
    expect(by("stress.long-seeded").kind).toBe("audit-only");
    expect(by("diagnostic.grid-query-sweep").kind).toBe("diagnostic-only");
    expect(by("oracle.query-order").kind).toBe("not-impacted");
  });

  test("reports count corpus, selection and deterministic cost", () => {
    const f = frontier(lab(clean), ["grid.query"]);
    const a = audit(lab(clean));
    expect(f.metrics).toMatchObject({ corpus: CORPUS.length, selected: 7, skipped: CORPUS.length - 7, failed: 0 });
    expect(f.metrics.cost).toBe(f.decisions.reduce((n, d) => n + (d.cost ?? 0), 0));
    expect(f.metrics.cost).toBeLessThan(a.metrics.cost);
    expect(frontier(lab(clean), ["grid.query"])).toEqual(f);
    // Oracle-only tests touch no backend.
    expect(a.decisions.find((d) => d.id === "oracle.query-order")!.cost).toBe(0);
  });
});

// A tiny synthetic corpus makes each selector-miss class reproducible in isolation.
describe("selector-miss classification", () => {
  const unit = (id: string, extra: Partial<EvidenceTest> = {}): EvidenceTest => ({
    id, level: "unit", purpose: "acceptance", policy: "selected", impacts: ["grid.query"],
    run: (s) => void s.grid({ size: 64, maxSpeed: 3, contactRadius: 2 }).contacts(), ...extra,
  });
  const failing = (id: string, extra: Partial<EvidenceTest> = {}) => unit(id, { ...extra, run: () => { throw new Error(`${id} broke`); } });
  const run = (corpus: EvidenceTest[], declared: string[], actual?: Component[]) => {
    const l = { corpus, subject: clean };
    return compare(corpus, frontier(l, declared), audit(l), actual);
  };
  const only = (c: ReturnType<typeof run>) => c.detections.filter((d) => d.stage === "audit").map((d) => [d.id, d.selector!.class, d.selector!.blocking]);

  test("missing impact edge", () => {
    const c = run([unit("a"), failing("b", { impacts: ["grid.index"] })], ["grid.query"], ["grid.query"]);
    expect(only(c)).toEqual([["b", "missing-impact-edge", true]]);
    expect(c.detections[0]!.implementation).toEqual({ test: "b", message: "b broke" });
  });

  test("undeclared change", () => {
    expect(only(run([unit("a"), failing("b", { impacts: ["grid.index"] })], ["grid.query"], ["grid.index"]))).toEqual([["b", "undeclared-change", true]]);
  });

  test("incorrect dominance", () => {
    const c = run([unit("a", { dominates: ["b"] }), failing("b")], ["grid.query"]);
    expect(only(c)).toEqual([["b", "incorrect-dominance", true]]);
    expect(c.detections[0]!.selector!.detail).toBe("dominated by a, which passed while b failed");
  });

  test("unique oracle information, blocking only when FRONTIER saw nothing", () => {
    expect(only(run([unit("a"), failing("b", { policy: "audit" })], ["grid.query"]))).toEqual([["b", "unique-oracle-information", true]]);
    expect(only(run([failing("a"), failing("b", { policy: "audit" })], ["grid.query"]))).toEqual([["b", "unique-oracle-information", false]]);
    expect(only(run([failing("a"), failing("b", { policy: "diagnostic" })], ["grid.query"]))).toEqual([["b", "unique-oracle-information", true]]);
  });

  test("a DIAGNOSE edge turns an audit-only failure into a diagnose-stage detection", () => {
    const c = run([failing("a"), failing("b", { policy: "diagnostic", diagnoses: ["a"] })], ["grid.query"]);
    expect(c.detections).toEqual([{ id: "a", stage: "frontier" }, { id: "b", stage: "diagnose", via: "a" }]);
    expect(c.metrics).toMatchObject({ diagnoseExpansion: 1, detectedByDiagnose: 1, detectedOnlyByAudit: 0 });
    expect(c.agree).toBe(true);
  });
});

describe("selector regressions", () => {
  test("the shipped ratchets hold on the corpus", () => {
    expect(checkRegressions(CORPUS, SELECTOR_REGRESSIONS)).toEqual([]);
  });

  test("a reproduced miss becomes a deterministic regression that fails until the metadata is fixed", () => {
    // Simulate a lost impact edge: the cell-border ratchets and everything above them stop declaring grid.query.
    const lossy = CORPUS.map((t) => ({ ...t, impacts: t.impacts.filter((c) => c !== "grid.query") }));
    const l = { corpus: lossy, subject: brokenSpan };
    const c = compare(lossy, frontier(l, ["grid.query"]), audit(l), ["grid.query"]);
    expect(c.agree).toBe(false);
    const r = regressionFromComparison(lossy, c, "lost-grid-query-edge")!;
    expect(r.changed).toEqual(["grid.query"]);
    expect(r.classes).toEqual(["missing-impact-edge"]);
    expect(r.mustReach).toContain("grid.neighbors-cell-border");
    expect(regressionFromComparison(lossy, c, "lost-grid-query-edge")).toEqual(r);
    // Fails on the lossy metadata, holds on the real corpus.
    expect(checkRegressions(lossy, [r])).toEqual([{ id: r.id, unreached: r.mustReach }]);
    expect(checkRegressions(CORPUS, [r])).toEqual([]);
  });

  test("no regression is produced when the comparison agrees", () => {
    const c = compare(CORPUS, frontier(lab(brokenSpan), ["grid.query"]), audit(lab(brokenSpan)));
    expect(regressionFromComparison(CORPUS, c, "none")).toBeUndefined();
  });
});
