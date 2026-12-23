// Replays traces against a backend, checks every boundary against the
// oracle, and renders deterministic JSON-lines evidence.

import type { BackendFactory, Command, Outcome, Snapshot, WorldConfig } from "./model.ts";
import { EMPTY_SNAPSHOT, fingerprint, oracleContacts, oracleStep } from "./oracle.ts";
import type { Trace } from "./traces.ts";

/** Observations at one trace boundary (after command `index`). */
export interface Boundary {
  index: number;
  command: Command;
  outcome: Outcome;
  step: number;
  totalEntities: number;
  activeEntities: number;
  localContacts: number;
  fingerprint: string;
}

export interface Violation {
  trace: string;
  index: number;
  /** `crash` ends the trace: the backend threw instead of answering. */
  field: "outcome" | "snapshot" | "contacts" | "crash";
  expected: unknown;
  actual: unknown;
}

export interface TraceRun {
  trace: string;
  boundaries: Boundary[];
  violations: Violation[];
}

export function runTrace(config: WorldConfig, factory: BackendFactory, trace: Trace): TraceRun {
  const backend = factory(config);
  const boundaries: Boundary[] = [];
  const violations: Violation[] = [];
  let spec = EMPTY_SNAPSHOT;
  for (const [index, command] of trace.commands.entries()) {
    const expected = oracleStep(config, spec, command);
    spec = expected.next;
    let outcome: Outcome;
    let snap: Snapshot;
    let contacts: number;
    try {
      outcome = backend.apply(command);
      snap = backend.snapshot();
      contacts = backend.contacts();
    } catch {
      violations.push({ trace: trace.name, index, field: "crash", expected: expected.outcome, actual: "crash" });
      break;
    }
    const fp = fingerprint(snap);
    const check = (field: Violation["field"], want: unknown, got: unknown) => {
      if (JSON.stringify(want) !== JSON.stringify(got)) violations.push({ trace: trace.name, index, field, expected: want, actual: got });
    };
    check("outcome", expected.outcome, outcome);
    check("snapshot", fingerprint(spec), fp);
    check("contacts", oracleContacts(config, spec), contacts);
    boundaries.push({
      index,
      command,
      outcome,
      step: snap.step,
      totalEntities: snap.entities.length,
      activeEntities: snap.entities.filter((e) => e.vx !== 0 || e.vy !== 0).length,
      localContacts: contacts,
      fingerprint: fp,
    });
  }
  return { trace: trace.name, boundaries, violations };
}

/** Backend-independent evidence: identical bytes mean identical observable behavior. */
export function renderEvidence(runs: TraceRun[]): string {
  return runs
    .flatMap((run) => run.boundaries.map((b) => JSON.stringify({ trace: run.trace, ...b })))
    .join("\n")
    .concat("\n");
}
