// FRONTIER / DIAGNOSE / AUDIT over an evidence corpus. Every decision carries
// a machine-readable kind and a reason; identical inputs always produce
// identical reports (cost is counted in backend operations, never clock time).

import type { BackendFactory } from "../world/model.ts";
import { FILE_IMPACTS } from "./corpus.ts";
import { COMPONENTS, type Component, type EvidenceTest, type Subject } from "./model.ts";

export type Status = "pass" | "fail";

/** Why a test was selected or skipped. */
export type DecisionKind = "mandatory" | "impacted" | "not-impacted" | "diagnostic-only" | "audit-only" | "dominated" | "audit";

export interface Decision {
  id: string;
  run: boolean;
  kind: DecisionKind;
  reason: string;
  /** Changed components this test declares an impact on. */
  impactedBy?: Component[];
  /** Kept FRONTIER tests that (transitively) dominate this one. */
  dominatedBy?: string[];
  status?: Status;
  message?: string;
  /** Backend operations (apply/snapshot/contacts) the run performed. */
  cost?: number;
}

export interface Metrics {
  corpus: number;
  selected: number;
  skipped: number;
  failed: number;
  /** Total backend operations over all run tests. */
  cost: number;
}

export interface Report {
  mode: "frontier" | "audit";
  /** Resolved changed components (frontier only). */
  changed: Component[];
  metrics: Metrics;
  decisions: Decision[];
  failures: string[];
}

export interface Lab {
  corpus: EvidenceTest[];
  subject: Subject;
}

export interface RunResult {
  status: Status;
  message?: string;
  cost: number;
}

/** Wraps a backend factory so every operation on every backend it creates is counted. */
function metered(factory: BackendFactory, count: () => void): BackendFactory {
  return (config) => {
    const b = factory(config);
    return {
      name: b.name,
      apply: (c) => (count(), b.apply(c)),
      snapshot: () => (count(), b.snapshot()),
      contacts: () => (count(), b.contacts()),
    };
  };
}

/** Runs one test in isolation, counting backend operations as its deterministic cost. */
export function runOne(test: EvidenceTest, subject: Subject): RunResult {
  let cost = 0;
  const count = () => void cost++;
  const s: Subject = { reference: metered(subject.reference, count), grid: metered(subject.grid, count) };
  try {
    test.run(s);
    return { status: "pass", cost };
  } catch (e) {
    return { status: "fail", message: (e instanceof Error ? e.message : String(e)).split("\n").slice(0, 6).join("\n"), cost };
  }
}

/** Structural problems in corpus metadata (empty when valid). */
export function corpusProblems(corpus: EvidenceTest[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const t of corpus) {
    if (ids.has(t.id)) problems.push(`duplicate id ${t.id}`);
    ids.add(t.id);
  }
  for (const t of corpus) {
    for (const c of t.impacts) if (!COMPONENTS.includes(c)) problems.push(`${t.id}: unknown component ${c}`);
    for (const r of [...(t.dominates ?? []), ...(t.diagnoses ?? [])]) if (!ids.has(r)) problems.push(`${t.id}: unknown test ${r}`);
    if (dominatedClosure(corpus, t.id).has(t.id)) problems.push(`${t.id}: dominance cycle`);
  }
  return problems;
}

/** All tests transitively dominated by `id`. */
function dominatedClosure(corpus: EvidenceTest[], id: string): Set<string> {
  const byId = new Map(corpus.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const stack = [...(byId.get(id)?.dominates ?? [])];
  while (stack.length) {
    const d = stack.pop()!;
    if (seen.has(d)) continue;
    seen.add(d);
    stack.push(...(byId.get(d)?.dominates ?? []));
  }
  return seen;
}

/** Tests DIAGNOSE would run after `id` fails: tests that diagnose it, and tests it dominates (sorted). */
export function expansionsOf(corpus: EvidenceTest[], id: string): [string, "diagnoses" | "dominated"][] {
  return [
    ...corpus.filter((t) => t.diagnoses?.includes(id)).map((t): [string, "diagnoses"] => [t.id, "diagnoses"]),
    ...(corpus.find((t) => t.id === id)?.dominates ?? []).map((d): [string, "dominated"] => [d, "dominated"]),
  ].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/**
 * Resolves declared change inputs (component names or repo paths) to components.
 * Unmapped paths conservatively impact every component.
 */
export function resolveChanges(inputs: string[]): Component[] {
  const out = new Set<Component>();
  for (const input of inputs) {
    if ((COMPONENTS as readonly string[]).includes(input)) {
      out.add(input as Component);
      continue;
    }
    if (!input.includes("/") && !input.includes(".")) throw new Error(`unknown component ${input}`);
    const hit = FILE_IMPACTS.find(([prefix]) => input === prefix || (prefix.endsWith("/") && input.startsWith(prefix)));
    for (const c of hit ? hit[1] : COMPONENTS) out.add(c);
  }
  return COMPONENTS.filter((c) => out.has(c));
}

/** Decides FRONTIER membership without executing anything. */
export function selectFrontier(corpus: EvidenceTest[], changed: Component[]): Decision[] {
  const changedSet = new Set(changed);
  const candidate = new Map<string, Pick<Decision, "kind" | "reason" | "impactedBy">>();
  const decisions = new Map<string, Decision>();
  for (const t of corpus) {
    const hits = t.impacts.filter((c) => changedSet.has(c));
    const impactedBy = hits.length ? { impactedBy: hits } : {};
    if (t.policy === "mandatory") candidate.set(t.id, { kind: "mandatory", reason: "mandatory", ...impactedBy });
    else if (!hits.length) decisions.set(t.id, { id: t.id, run: false, kind: "not-impacted", reason: "not impacted" });
    else if (t.policy === "diagnostic") {
      decisions.set(t.id, { id: t.id, run: false, kind: "diagnostic-only", reason: `impacted (${hits.join(", ")}) but diagnostic-only`, ...impactedBy });
    } else if (t.policy === "audit") {
      decisions.set(t.id, { id: t.id, run: false, kind: "audit-only", reason: `impacted (${hits.join(", ")}) but audit-only`, ...impactedBy });
    } else candidate.set(t.id, { kind: "impacted", reason: `impacted by ${hits.join(", ")}`, ...impactedBy });
  }
  // Keep candidates no other candidate (transitively) dominates; mandatory evidence is never dropped.
  const closures = new Map([...candidate.keys()].map((id) => [id, dominatedClosure(corpus, id)]));
  const dominators = (id: string) => [...candidate.keys()].filter((d) => d !== id && closures.get(d)!.has(id));
  const kept = new Set([...candidate.keys()].filter((id) => candidate.get(id)!.kind === "mandatory" || dominators(id).length === 0));
  for (const [id, c] of candidate) {
    if (kept.has(id)) decisions.set(id, { id, run: true, ...c });
    else {
      const by = dominators(id).filter((d) => kept.has(d));
      decisions.set(id, { id, run: false, ...c, kind: "dominated", reason: `${c.reason}; dominated by ${by.join(", ")}`, dominatedBy: by });
    }
  }
  return corpus.map((t) => decisions.get(t.id)!);
}

function execute(lab: Lab, mode: Report["mode"], changed: Component[], decisions: Decision[]): Report {
  const byId = new Map(lab.corpus.map((t) => [t.id, t]));
  const ran = decisions.map((d) => (d.run ? { ...d, ...runOne(byId.get(d.id)!, lab.subject) } : d));
  const failures = ran.filter((d) => d.status === "fail").map((d) => d.id);
  const selected = ran.filter((d) => d.run).length;
  const metrics: Metrics = {
    corpus: ran.length,
    selected,
    skipped: ran.length - selected,
    failed: failures.length,
    cost: ran.reduce((n, d) => n + (d.cost ?? 0), 0),
  };
  return { mode, changed, metrics, decisions: ran, failures };
}

export function frontier(lab: Lab, changeInputs: string[]): Report {
  const changed = resolveChanges(changeInputs);
  return execute(lab, "frontier", changed, selectFrontier(lab.corpus, changed));
}

export function audit(lab: Lab): Report {
  return execute(lab, "audit", [], lab.corpus.map((t): Decision => ({ id: t.id, run: true, kind: "audit", reason: "audit: full corpus" })));
}

export interface Expansion {
  id: string;
  /** Failed test that led here. */
  from: string;
  reason: "diagnoses" | "dominated";
  status: Status;
  message?: string;
  cost: number;
}

export interface Diagnosis {
  failed: string;
  /** Whether the starting test failed when re-run. */
  reproduced: boolean;
  expansions: Expansion[];
  /** Failing tests whose own expansion found no further failure: the narrowest evidence. */
  narrowest: string[];
  /** Backend operations over the re-run and every expansion. */
  cost: number;
}

const LEVEL_ORDER = { unit: 0, integration: 1, e2e: 2 } as const;

/**
 * Re-runs `failedId`, then breadth-first runs tests that diagnose a failing
 * test or are dominated by it, expanding again from each new failure.
 */
export function diagnose(lab: Lab, failedId: string): Diagnosis {
  const byId = new Map(lab.corpus.map((t) => [t.id, t]));
  const start = byId.get(failedId);
  if (!start) throw new Error(`unknown test ${failedId}`);
  const first = runOne(start, lab.subject);
  const reproduced = first.status === "fail";
  const expansions: Expansion[] = [];
  const status = new Map<string, Status>([[failedId, first.status]]);
  const queue = reproduced ? [failedId] : [];
  while (queue.length) {
    const from = queue.shift()!;
    for (const [id, reason] of expansionsOf(lab.corpus, from)) {
      if (status.has(id)) continue;
      const r = runOne(byId.get(id)!, lab.subject);
      status.set(id, r.status);
      expansions.push({ id, from, reason, ...r });
      if (r.status === "fail") queue.push(id);
    }
  }
  const failing = [...status].filter(([, s]) => s === "fail").map(([id]) => id);
  const narrowest = failing
    .filter((id) => !expansionsOf(lab.corpus, id).some(([c]) => status.get(c) === "fail"))
    .sort((a, b) => LEVEL_ORDER[byId.get(a)!.level] - LEVEL_ORDER[byId.get(b)!.level] || (a < b ? -1 : 1));
  return { failed: failedId, reproduced, expansions, narrowest, cost: expansions.reduce((n, e) => n + e.cost, first.cost) };
}

/**
 * Why FRONTIER skipped evidence that failed in AUDIT and nothing reached:
 * - missing-impact-edge: the test does not declare an impact on the changed component;
 * - undeclared-change: the test declares the truly changed component, but the change was not declared;
 * - incorrect-dominance: a dominator ran and passed while the dominated test failed;
 * - unique-oracle-information: diagnostic-/audit-only evidence saw a failure nothing on the frontier path saw.
 */
export type MissClass = "missing-impact-edge" | "undeclared-change" | "incorrect-dominance" | "unique-oracle-information";

export interface SelectorFailure {
  class: MissClass;
  detail: string;
  /**
   * False only for audit-only evidence deferred by policy while FRONTIER still
   * detected the defect; every other selector failure fails the comparison.
   */
  blocking: boolean;
}

/** Where an AUDIT failure would first have been detected under FRONTIER → DIAGNOSE → AUDIT. */
export type Stage = "frontier" | "diagnose" | "audit";

export interface Detection {
  id: string;
  stage: Stage;
  /** For `diagnose`: the FRONTIER failure whose expansion reaches this test. */
  via?: string;
  /** For `audit` (delayed detection): the failure counted twice, once per defect. */
  implementation?: { test: string; message?: string };
  selector?: SelectorFailure;
}

export interface ComparisonMetrics {
  corpus: number;
  frontierSelected: number;
  frontierSkipped: number;
  frontierCost: number;
  auditCost: number;
  frontierFailures: number;
  auditFailures: number;
  /** Tests DIAGNOSE would run from the FRONTIER failures (replayed on AUDIT outcomes). */
  diagnoseExpansion: number;
  /** AUDIT failures first detected by DIAGNOSE (one stage late). */
  detectedByDiagnose: number;
  /** AUDIT failures detected only by AUDIT (delayed until the next audit). */
  detectedOnlyByAudit: number;
  blockingSelectorFailures: number;
}

export interface Comparison {
  /** No blocking selector failure, no inconsistency, and FRONTIER detected the defect when AUDIT did. */
  agree: boolean;
  /** Declared changed components FRONTIER selected for. */
  changed: Component[];
  /** Ground-truth changed components, when known (e.g. a defect campaign). */
  actual?: Component[];
  metrics: ComparisonMetrics;
  frontierFailures: string[];
  auditFailures: string[];
  /** One entry per AUDIT failure, in corpus order. */
  detections: Detection[];
  /** Tests that failed in FRONTIER but passed in AUDIT (nondeterminism). */
  inconsistent: string[];
}

function classify(test: EvidenceTest, d: Decision | undefined, f: Report, actual: Component[] | undefined): Omit<SelectorFailure, "blocking"> {
  if (d?.kind === "dominated") {
    return { class: "incorrect-dominance", detail: `dominated by ${d.dominatedBy!.join(", ")}, which passed while ${test.id} failed` };
  }
  if (d?.kind === "diagnostic-only" || d?.kind === "audit-only") {
    return { class: "unique-oracle-information", detail: `${d.kind} evidence failed and no FRONTIER failure leads to it` };
  }
  const truly = actual?.filter((c) => test.impacts.includes(c)) ?? [];
  if (truly.length) {
    return { class: "undeclared-change", detail: `declares ${truly.join(", ")}, which changed but was not declared (${f.changed.join(", ") || "none"})` };
  }
  const changed = actual ?? f.changed;
  return { class: "missing-impact-edge", detail: `no impact edge to changed ${changed.join(", ") || "(nothing)"}; declares ${test.impacts.join(", ")}` };
}

/**
 * Compares a FRONTIER run with an AUDIT run on the same subject. Every AUDIT
 * failure gets a detection stage; failures only AUDIT detects are reported as
 * both an implementation failure and a classified selector failure.
 */
export function compare(corpus: EvidenceTest[], f: Report, a: Report, actual?: Component[]): Comparison {
  const byId = new Map(corpus.map((t) => [t.id, t]));
  const fd = new Map(f.decisions.map((d) => [d.id, d]));
  const ad = new Map(a.decisions.map((d) => [d.id, d]));
  const auditFailed = new Set(a.failures);
  // Replay DIAGNOSE on audit outcomes: from each frontier failure, run every expansion and continue from failures.
  const via = new Map<string, string>(f.failures.map((id) => [id, id]));
  const visited = new Set<string>(f.failures);
  const queue = [...f.failures];
  let diagnoseExpansion = 0;
  while (queue.length) {
    const from = queue.shift()!;
    for (const [id] of expansionsOf(corpus, from)) {
      if (visited.has(id)) continue;
      visited.add(id);
      diagnoseExpansion++;
      if (!auditFailed.has(id)) continue;
      via.set(id, via.get(from)!);
      queue.push(id);
    }
  }
  const caught = f.failures.length > 0;
  const detections = a.failures.map((id): Detection => {
    if (fd.get(id)?.run && f.failures.includes(id)) return { id, stage: "frontier" };
    if (via.has(id)) return { id, stage: "diagnose", via: via.get(id)! };
    const test = byId.get(id)!;
    const d = fd.get(id);
    const deferredByPolicy = d?.kind === "audit-only" && caught;
    return {
      id,
      stage: "audit",
      implementation: { test: id, ...(ad.get(id)?.message ? { message: ad.get(id)!.message } : {}) },
      selector: { ...classify(test, d, f, actual), blocking: !deferredByPolicy },
    };
  });
  const inconsistent = f.failures.filter((id) => !auditFailed.has(id));
  const blocking = detections.filter((x) => x.selector?.blocking).length;
  return {
    agree: blocking === 0 && inconsistent.length === 0 && (a.failures.length === 0 || caught),
    changed: f.changed,
    ...(actual ? { actual } : {}),
    metrics: {
      corpus: corpus.length,
      frontierSelected: f.metrics.selected,
      frontierSkipped: f.metrics.skipped,
      frontierCost: f.metrics.cost,
      auditCost: a.metrics.cost,
      frontierFailures: f.failures.length,
      auditFailures: a.failures.length,
      diagnoseExpansion,
      detectedByDiagnose: detections.filter((x) => x.stage === "diagnose").length,
      detectedOnlyByAudit: detections.filter((x) => x.stage === "audit").length,
      blockingSelectorFailures: blocking,
    },
    frontierFailures: f.failures,
    auditFailures: a.failures,
    detections,
    inconsistent,
  };
}
