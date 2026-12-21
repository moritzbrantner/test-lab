// The stateful-engine experiment: every fixture trace on both backends,
// oracle-checked, cross-compared, and replayed twice for determinism.

import { GridWorld, ReferenceWorld } from "./backends.ts";
import type { BackendFactory, WorldConfig } from "./model.ts";
import { renderEvidence, runTrace, type Violation } from "./run.ts";
import { fixtureTraces } from "./traces.ts";

export const BACKENDS: Record<string, BackendFactory> = {
  reference: (c) => new ReferenceWorld(c),
  grid: (c) => new GridWorld(c),
};

export interface ExperimentResult {
  ok: boolean;
  evidence: Record<string, string>;
  violations: Record<string, Violation[]>;
  /** Backends whose evidence differs from the reference. */
  divergent: string[];
  /** Backends whose second replay produced different bytes. */
  nondeterministic: string[];
}

export function runExperiment(config: WorldConfig, backends: Record<string, BackendFactory> = BACKENDS): ExperimentResult {
  const traces = fixtureTraces(config);
  const evidence: Record<string, string> = {};
  const violations: Record<string, Violation[]> = {};
  const nondeterministic: string[] = [];
  for (const [name, factory] of Object.entries(backends)) {
    const runs = traces.map((t) => runTrace(config, factory, t));
    evidence[name] = renderEvidence(runs);
    violations[name] = runs.flatMap((r) => r.violations);
    const replay = renderEvidence(traces.map((t) => runTrace(config, factory, t)));
    if (replay !== evidence[name]) nondeterministic.push(name);
  }
  const baseline = evidence.reference;
  const divergent = Object.keys(evidence).filter((n) => evidence[n] !== baseline);
  const ok = Object.values(violations).every((v) => v.length === 0) && divergent.length === 0 && nondeterministic.length === 0;
  return { ok, evidence, violations, divergent, nondeterministic };
}
