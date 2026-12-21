// FRONTIER / DIAGNOSE / AUDIT over an evidence corpus. Every decision carries
// a reason; identical inputs always produce identical reports.

import { FILE_IMPACTS } from "./corpus.ts";
import { COMPONENTS, type Component, type EvidenceTest, type Subject } from "./model.ts";

export type Status = "pass" | "fail";

export interface Decision {
  id: string;
  run: boolean;
  reason: string;
  status?: Status;
  message?: string;
}

export interface Report {
  mode: "frontier" | "audit";
  /** Resolved changed components (frontier only). */
  changed: Component[];
  decisions: Decision[];
  failures: string[];
}

export interface Lab {
  corpus: EvidenceTest[];
  subject: Subject;
}

/** Runs one test in isolation. */
export function runOne(test: EvidenceTest, subject: Subject): { status: Status; message?: string } {
  try {
    test.run(subject);
    return { status: "pass" };
  } catch (e) {
    return { status: "fail", message: (e instanceof Error ? e.message : String(e)).split("\n").slice(0, 6).join("\n") };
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
  const candidate = new Map<string, string>();
  const decisions = new Map<string, Decision>();
  for (const t of corpus) {
    const hits = t.impacts.filter((c) => changedSet.has(c));
    if (t.policy === "mandatory") candidate.set(t.id, "mandatory");
    else if (!hits.length) decisions.set(t.id, { id: t.id, run: false, reason: "not impacted" });
    else if (t.policy === "diagnostic") decisions.set(t.id, { id: t.id, run: false, reason: `impacted (${hits.join(", ")}) but diagnostic-only` });
    else if (t.policy === "audit") decisions.set(t.id, { id: t.id, run: false, reason: `impacted (${hits.join(", ")}) but audit-only` });
    else candidate.set(t.id, `impacted by ${hits.join(", ")}`);
  }
  // Keep candidates no other candidate (transitively) dominates; mandatory evidence is never dropped.
  const closures = new Map([...candidate.keys()].map((id) => [id, dominatedClosure(corpus, id)]));
  const dominators = (id: string) => [...candidate.keys()].filter((d) => d !== id && closures.get(d)!.has(id));
  const kept = new Set([...candidate.keys()].filter((id) => candidate.get(id) === "mandatory" || dominators(id).length === 0));
  for (const [id, reason] of candidate) {
    if (kept.has(id)) decisions.set(id, { id, run: true, reason });
    else {
      const by = dominators(id).filter((d) => kept.has(d));
      decisions.set(id, { id, run: false, reason: `${reason}; dominated by ${by.join(", ")}` });
    }
  }
  return corpus.map((t) => decisions.get(t.id)!);
}

function execute(lab: Lab, mode: Report["mode"], changed: Component[], decisions: Decision[]): Report {
  const byId = new Map(lab.corpus.map((t) => [t.id, t]));
  const ran = decisions.map((d) => (d.run ? { ...d, ...runOne(byId.get(d.id)!, lab.subject) } : d));
  return { mode, changed, decisions: ran, failures: ran.filter((d) => d.status === "fail").map((d) => d.id) };
}

export function frontier(lab: Lab, changeInputs: string[]): Report {
  const changed = resolveChanges(changeInputs);
  return execute(lab, "frontier", changed, selectFrontier(lab.corpus, changed));
}

export function audit(lab: Lab): Report {
  return execute(lab, "audit", [], lab.corpus.map((t) => ({ id: t.id, run: true, reason: "audit: full corpus" })));
}

export interface Expansion {
  id: string;
  /** Failed test that led here. */
  from: string;
  reason: "diagnoses" | "dominated";
  status: Status;
  message?: string;
}

export interface Diagnosis {
  failed: string;
  /** Whether the starting test failed when re-run. */
  reproduced: boolean;
  expansions: Expansion[];
  /** Failing tests whose own expansion found no further failure: the narrowest evidence. */
  narrowest: string[];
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
  const reproduced = runOne(start, lab.subject).status === "fail";
  const expansions: Expansion[] = [];
  const status = new Map<string, Status>([[failedId, reproduced ? "fail" : "pass"]]);
  const candidatesOf = (id: string): [string, Expansion["reason"]][] =>
    [
      ...lab.corpus.filter((t) => t.diagnoses?.includes(id)).map((t): [string, Expansion["reason"]] => [t.id, "diagnoses"]),
      ...(byId.get(id)!.dominates ?? []).map((d): [string, Expansion["reason"]] => [d, "dominated"]),
    ].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const queue = reproduced ? [failedId] : [];
  while (queue.length) {
    const from = queue.shift()!;
    for (const [id, reason] of candidatesOf(from)) {
      if (status.has(id)) continue;
      const r = runOne(byId.get(id)!, lab.subject);
      status.set(id, r.status);
      expansions.push({ id, from, reason, ...r });
      if (r.status === "fail") queue.push(id);
    }
  }
  const failing = [...status].filter(([, s]) => s === "fail").map(([id]) => id);
  const narrowest = failing
    .filter((id) => !candidatesOf(id).some(([c]) => status.get(c) === "fail"))
    .sort((a, b) => LEVEL_ORDER[byId.get(a)!.level] - LEVEL_ORDER[byId.get(b)!.level] || (a < b ? -1 : 1));
  return { failed: failedId, reproduced, expansions, narrowest };
}

export interface Comparison {
  /** FRONTIER detected the defect when AUDIT did, and every audit failure is run, covered or deferred. */
  agree: boolean;
  frontierRan: number;
  auditRan: number;
  frontierFailures: string[];
  auditFailures: string[];
  /** Audit failures FRONTIER skipped but DIAGNOSE from a FRONTIER failure would reach. */
  covered: { id: string; via: string }[];
  /** Audit-only evidence that failed and nothing above reaches: delayed by policy, not a selector defect. */
  deferred: string[];
  /** Audit failures FRONTIER skipped and no FRONTIER failure leads to (selector misses). */
  missed: { id: string; reason: string }[];
  /** Tests that failed in FRONTIER but passed in AUDIT (nondeterminism). */
  inconsistent: string[];
}

export function compare(corpus: EvidenceTest[], f: Report, a: Report): Comparison {
  const fd = new Map(f.decisions.map((d) => [d.id, d]));
  const auditFailed = new Set(a.failures);
  // Replay DIAGNOSE on audit outcomes: from each frontier failure, follow diagnoses/dominates edges through failing tests.
  const via = new Map<string, string>(f.failures.map((id) => [id, id]));
  const queue = [...f.failures];
  while (queue.length) {
    const from = queue.shift()!;
    const next = [
      ...corpus.filter((t) => t.diagnoses?.includes(from)).map((t) => t.id),
      ...(corpus.find((t) => t.id === from)?.dominates ?? []),
    ];
    for (const id of next) {
      if (via.has(id) || !auditFailed.has(id)) continue;
      via.set(id, via.get(from)!);
      queue.push(id);
    }
  }
  const skipped = a.failures.filter((id) => !fd.get(id)?.run);
  const auditOnly = (id: string) => corpus.find((t) => t.id === id)?.policy === "audit";
  const covered = skipped.filter((id) => via.has(id)).map((id) => ({ id, via: via.get(id)! }));
  const deferred = skipped.filter((id) => !via.has(id) && auditOnly(id));
  const missed = skipped
    .filter((id) => !via.has(id) && !auditOnly(id))
    .map((id) => ({ id, reason: fd.get(id)?.reason ?? "absent from frontier" }));
  const inconsistent = f.failures.filter((id) => !auditFailed.has(id));
  return {
    agree: missed.length === 0 && inconsistent.length === 0 && (a.failures.length === 0 || f.failures.length > 0),
    frontierRan: f.decisions.filter((d) => d.run).length,
    auditRan: a.decisions.filter((d) => d.run).length,
    frontierFailures: f.failures,
    auditFailures: a.failures,
    covered,
    deferred,
    missed,
    inconsistent,
  };
}
