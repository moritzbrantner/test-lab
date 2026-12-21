// The M1 evidence corpus: ~30 tests over the #12 world engine with explicit
// impact, dominance and diagnostic metadata. Every test takes the subject as
// input so defective backends (test/fixtures) can be validated the same way.

import { deepStrictEqual, equal, notDeepStrictEqual, ok } from "node:assert/strict";
import { join } from "node:path";
import { runExperiment } from "../world/experiment.ts";
import { type BackendFactory, type Command, DEFAULT_CONFIG, type Outcome, type Snapshot } from "../world/model.ts";
import { EMPTY_SNAPSHOT, fingerprint, oracleContacts, oracleStep } from "../world/oracle.ts";
import { renderEvidence, runTrace } from "../world/run.ts";
import { FIXTURE_LENGTH, FIXTURE_SEEDS, fixtureTraces, scriptedTraces, seededTrace, type Trace } from "../world/traces.ts";
import { COMPONENTS, type Component, type EvidenceTest, type Subject } from "./model.ts";

const cfg = DEFAULT_CONFIG;
const ins = (id: number, x: number, y: number, vx = 0, vy = 0): Command => ({ op: "insert", id, x, y, vx, vy });
const q = (id: number, radius: number): Command => ({ op: "query-neighbors", id, radius });
const move = (id: number, x: number, y: number): Command => ({ op: "move", id, x, y });
const remove = (id: number): Command => ({ op: "remove", id });
const tick: Command = { op: "tick" };
const code = (o: Outcome) => (o.ok ? "ok" : o.error);

function backends(s: Subject): [string, BackendFactory][] {
  return [
    ["reference", s.reference],
    ["grid", s.grid],
  ];
}

function play(factory: BackendFactory, commands: Command[]) {
  const backend = factory(cfg);
  const outcomes = commands.map((c) => backend.apply(c));
  return { backend, outcomes };
}

function oracleState(commands: Command[]): Snapshot {
  return commands.reduce((s, c) => oracleStep(cfg, s, c).next, EMPTY_SNAPSHOT);
}

/** Fails with the first oracle violation of `trace` on each given backend. */
function matchesOracle(subjectBackends: [string, BackendFactory][], traces: Trace[]) {
  for (const [name, factory] of subjectBackends) {
    for (const trace of traces) {
      const v = runTrace(cfg, factory, trace).violations;
      if (v.length) throw new Error(`${name} ${trace.name}: ${v.length} violations, first ${JSON.stringify(v[0])}`);
    }
  }
}

const scripted = (name: string) => scriptedTraces(cfg).find((t) => t.name === name)!;
const BACKEND_COMPONENTS: Component[] = [
  "command.validate", "command.insert", "command.remove", "command.move", "command.query", "command.tick",
  "reference.scan", "grid.index", "grid.query",
];
const ENGINE: Component[] = [...BACKEND_COMPONENTS, "oracle", "fingerprint", "run", "traces"];
const INTEGRATION = [
  "integration.lifecycle", "integration.empty-world", "integration.duplicate-ids", "integration.invalid-mutations",
  "integration.repeated-tick", "integration.seeded.reference", "integration.seeded.grid",
];

export const CORPUS: EvidenceTest[] = [
  // ---- unit: oracle (no subject needed; the oracle is shared ground truth)
  {
    id: "oracle.insert-validation", level: "unit", purpose: "invariant", policy: "mandatory",
    impacts: ["oracle"], diagnoses: ["integration.invalid-mutations", "integration.duplicate-ids"],
    run() {
      const step = (s: Snapshot, c: Command) => code(oracleStep(cfg, s, c).outcome);
      const one = oracleState([ins(1, 0, 0)]);
      deepStrictEqual(
        [step(EMPTY_SNAPSHOT, ins(-1, 0, 0)), step(EMPTY_SNAPSHOT, ins(1.5, 0, 0)), step(EMPTY_SNAPSHOT, ins(1, cfg.size, 0)),
          step(EMPTY_SNAPSHOT, ins(1, 0, 0, cfg.maxSpeed + 1, 0)), step(one, ins(1, 2, 2)), step(EMPTY_SNAPSHOT, ins(1, 0, 0))],
        ["invalid-id", "invalid-id", "invalid-position", "invalid-velocity", "duplicate-id", "ok"],
      );
    },
  },
  {
    id: "oracle.query-order", level: "unit", purpose: "acceptance", policy: "selected",
    impacts: ["oracle"], diagnoses: ["integration.lifecycle"],
    run() {
      const s = oracleState([ins(1, 10, 10), ins(2, 11, 10), ins(3, 10, 12), ins(4, 9, 11), ins(5, 9, 10)]);
      deepStrictEqual(oracleStep(cfg, s, q(1, 2)).outcome, { ok: true, neighbors: [2, 5, 4, 3] });
      deepStrictEqual(oracleStep(cfg, s, q(1, 1)).outcome, { ok: true, neighbors: [2, 5] });
    },
  },
  {
    id: "oracle.tick-reflection", level: "unit", purpose: "acceptance", policy: "selected",
    impacts: ["oracle"], diagnoses: ["integration.repeated-tick"],
    run() {
      const next = oracleStep(cfg, oracleState([ins(1, 0, cfg.size - 2, -3, 3)]), tick).next;
      deepStrictEqual(next, { step: 1, entities: [{ id: 1, x: 3, y: 2 * (cfg.size - 1) - (cfg.size + 1), vx: 3, vy: -3 }] });
    },
  },
  {
    id: "oracle.contacts-pairs", level: "unit", purpose: "invariant", policy: "selected",
    impacts: ["oracle"], diagnoses: ["integration.seeded.reference", "integration.seeded.grid"],
    run() {
      equal(oracleContacts(cfg, oracleState([ins(1, 0, 0), ins(2, 1, 1), ins(3, 2, 2), ins(4, 10, 10)])), 2);
      equal(oracleContacts(cfg, EMPTY_SNAPSHOT), 0);
    },
  },
  {
    id: "fingerprint.canonical", level: "unit", purpose: "invariant", policy: "mandatory",
    impacts: ["fingerprint"], diagnoses: ["e2e.experiment"],
    run() {
      const s = oracleState([ins(2, 3, 4, 1, -1), ins(1, 5, 6)]);
      equal(fingerprint(s), fingerprint(structuredClone(s)));
      ok(/^[0-9a-f]{16}$/.test(fingerprint(s)));
      notDeepStrictEqual(fingerprint(s), fingerprint({ ...s, step: 1 }));
      notDeepStrictEqual(fingerprint(EMPTY_SNAPSHOT), fingerprint(s));
    },
  },

  // ---- unit: backends, exact expected outputs
  {
    id: "backend.validation-errors", level: "unit", purpose: "acceptance", policy: "selected",
    impacts: ["command.validate"], diagnoses: ["integration.invalid-mutations", "integration.duplicate-ids"],
    run(s) {
      for (const [name, f] of backends(s)) {
        const { backend, outcomes } = play(f, [
          ins(-1, 0, 0), ins(1, 0, 0), ins(1, 1, 1), move(2, 0, 0), move(1, cfg.size, 0), q(1, -1),
          ins(2, 0, 0, cfg.maxSpeed + 1, 0), remove(-1),
        ]);
        deepStrictEqual(outcomes.map(code), [
          "invalid-id", "ok", "duplicate-id", "unknown-id", "invalid-position", "invalid-radius", "invalid-velocity", "invalid-id",
        ], name);
        deepStrictEqual(backend.snapshot(), { step: 0, entities: [{ id: 1, x: 0, y: 0, vx: 0, vy: 0 }] }, name);
      }
    },
  },
  {
    id: "backend.insert-remove", level: "unit", purpose: "development", policy: "selected",
    impacts: ["command.insert", "command.remove"], diagnoses: ["integration.lifecycle", "integration.duplicate-ids"],
    run(s) {
      for (const [name, f] of backends(s)) {
        const { backend, outcomes } = play(f, [ins(3, 1, 1), ins(1, 2, 2), ins(2, 3, 3), remove(2), remove(2)]);
        deepStrictEqual(outcomes.map(code), ["ok", "ok", "ok", "ok", "unknown-id"], name);
        deepStrictEqual(backend.snapshot().entities.map((e) => e.id), [1, 3], name);
        equal(code(backend.apply(ins(2, 4, 4))), "ok", name);
        deepStrictEqual(backend.snapshot().entities.map((e) => e.id), [1, 2, 3], name);
      }
    },
  },
  {
    id: "backend.move", level: "unit", purpose: "development", policy: "selected",
    impacts: ["command.move"], diagnoses: ["integration.lifecycle"],
    run(s) {
      for (const [name, f] of backends(s)) {
        const { backend } = play(f, [ins(1, 0, 0, 1, 2), move(1, 40, 50)]);
        deepStrictEqual(backend.snapshot().entities, [{ id: 1, x: 40, y: 50, vx: 1, vy: 2 }], name);
      }
    },
  },
  {
    id: "backend.tick-reflect", level: "unit", purpose: "acceptance", policy: "selected",
    impacts: ["command.tick"], diagnoses: ["integration.repeated-tick", "integration.empty-world"],
    run(s) {
      const max = cfg.size - 1;
      for (const [name, f] of backends(s)) {
        const { backend } = play(f, [ins(1, max - 1, 1, 3, -3), tick]);
        deepStrictEqual(backend.snapshot(), { step: 1, entities: [{ id: 1, x: 2 * max - (max + 2), y: 2, vx: -3, vy: 3 }] }, name);
        backend.apply(tick);
        deepStrictEqual(backend.snapshot().entities[0], { id: 1, x: max - 5, y: 5, vx: -3, vy: 3 }, name);
      }
    },
  },
  {
    id: "reference.neighbors", level: "unit", purpose: "acceptance", policy: "selected",
    impacts: ["reference.scan", "command.query"], diagnoses: ["integration.seeded.reference", "integration.lifecycle"],
    run(s) {
      const { outcomes } = play(s.reference, [ins(1, 10, 10), ins(2, 13, 14), ins(3, 14, 14), q(1, 5), q(1, 0), q(2, 1)]);
      deepStrictEqual(outcomes.slice(3), [{ ok: true, neighbors: [2] }, { ok: true, neighbors: [] }, { ok: true, neighbors: [3] }]);
    },
  },
  {
    id: "reference.contacts", level: "unit", purpose: "acceptance", policy: "selected",
    impacts: ["reference.scan"], diagnoses: ["integration.seeded.reference"],
    run(s) {
      const { backend } = play(s.reference, [ins(1, 7, 0), ins(2, 8, 0), ins(3, 9, 1), ins(4, 30, 30)]);
      equal(backend.contacts(), 2);
      backend.apply(remove(2));
      equal(backend.contacts(), 0);
    },
  },
  {
    id: "grid.neighbors-cell-border", level: "unit", purpose: "regression", policy: "selected",
    impacts: ["grid.query", "command.query"],
    diagnoses: ["integration.seeded.grid", "integration.lifecycle", "diagnostic.grid-query-sweep"],
    run(s) {
      const { outcomes } = play(s.grid, [ins(1, 7, 7), ins(2, 8, 8), ins(3, 8, 7), q(1, 1), q(1, 2), q(2, 1)]);
      deepStrictEqual(outcomes.slice(3), [{ ok: true, neighbors: [3] }, { ok: true, neighbors: [3, 2] }, { ok: true, neighbors: [3] }]);
    },
  },
  {
    id: "grid.neighbors-after-move", level: "unit", purpose: "regression", policy: "selected",
    impacts: ["grid.index", "grid.query", "command.move"], diagnoses: ["integration.seeded.grid", "integration.lifecycle"],
    run(s) {
      const { outcomes } = play(s.grid, [
        ins(1, 5, 5), ins(2, 30, 30), q(1, 3), move(2, 6, 6), q(1, 3), move(2, 9, 5), q(1, 4), remove(2), q(1, 64),
      ]);
      deepStrictEqual([2, 4, 6, 8].map((i) => outcomes[i]), [
        { ok: true, neighbors: [] }, { ok: true, neighbors: [2] }, { ok: true, neighbors: [2] }, { ok: true, neighbors: [] },
      ]);
    },
  },
  {
    id: "grid.contacts-cell-border", level: "unit", purpose: "regression", policy: "selected",
    impacts: ["grid.query"], diagnoses: ["integration.seeded.grid"],
    run(s) {
      const { backend } = play(s.grid, [ins(1, 7, 0), ins(2, 8, 0), ins(3, 9, 1), ins(4, 30, 30)]);
      equal(backend.contacts(), 2);
    },
  },

  // ---- unit: trace generation and the runner
  {
    id: "traces.seeded-deterministic", level: "unit", purpose: "invariant", policy: "mandatory",
    impacts: ["traces"], diagnoses: ["e2e.experiment", "integration.seeded.reference", "integration.seeded.grid"],
    run() {
      const a = seededTrace(cfg, 5, 200);
      deepStrictEqual(a, seededTrace(cfg, 5, 200));
      notDeepStrictEqual(a.commands, seededTrace(cfg, 6, 200).commands);
      equal(a.name, "seeded-5");
      equal(a.commands.length, 200);
    },
  },
  {
    id: "traces.fixture-shape", level: "unit", purpose: "acceptance", policy: "selected",
    impacts: ["traces"], diagnoses: ["e2e.experiment"],
    run() {
      const traces = fixtureTraces(cfg);
      deepStrictEqual(traces.map((t) => t.name), [
        "lifecycle", "empty-world", "duplicate-ids", "invalid-mutations", "repeated-tick", ...FIXTURE_SEEDS.map((s) => `seeded-${s}`),
      ]);
      ok(traces.slice(5).every((t) => t.commands.length === FIXTURE_LENGTH));
    },
  },
  {
    id: "run.violation-detection", level: "unit", purpose: "invariant", policy: "selected",
    impacts: ["run", "oracle"], diagnoses: ["e2e.experiment"],
    run(s) {
      const trace = scripted("lifecycle");
      equal(runTrace(cfg, s.reference, trace).violations.length, 0);
      // A test double that miscounts contacts at every boundary.
      const lying: BackendFactory = (c) => {
        const b = s.reference(c);
        return { name: "lying", apply: (cmd) => b.apply(cmd), snapshot: () => b.snapshot(), contacts: () => b.contacts() + 1 };
      };
      const v = runTrace(cfg, lying, trace).violations;
      equal(v.length, trace.commands.length);
      ok(v.every((x) => x.field === "contacts"));
    },
  },
  {
    id: "run.evidence-render", level: "unit", purpose: "acceptance", policy: "selected",
    impacts: ["run"], diagnoses: ["e2e.experiment"],
    run(s) {
      const trace = scripted("empty-world");
      const text = renderEvidence([runTrace(cfg, s.reference, trace)]);
      ok(text.endsWith("\n"));
      const lines = text.trimEnd().split("\n").map((l) => JSON.parse(l));
      deepStrictEqual(lines.map((l) => [l.trace, l.index]), trace.commands.map((_, i) => ["empty-world", i]));
    },
  },

  // ---- integration: backends against the oracle over whole traces
  ...(
    [
      ["lifecycle", ["command.insert", "command.remove", "command.move", "command.query", "reference.scan", "grid.index", "grid.query"]],
      ["empty-world", ["command.validate", "command.remove", "command.move", "command.query", "command.tick"]],
      ["duplicate-ids", ["command.validate", "command.insert", "command.remove", "command.query", "grid.index"]],
      ["invalid-mutations", ["command.validate", "command.insert", "command.move", "command.query", "command.remove"]],
      ["repeated-tick", ["command.tick", "command.query", "grid.index", "grid.query", "reference.scan"]],
    ] as [string, Component[]][]
  ).map(([trace, impacts]): EvidenceTest => ({
    id: `integration.${trace}`, level: "integration", purpose: "acceptance", policy: "selected",
    impacts: [...impacts, "oracle", "fingerprint", "run", "traces"],
    run: (s) => matchesOracle(backends(s), [scripted(trace)]),
  })),
  {
    id: "integration.seeded.reference", level: "integration", purpose: "invariant", policy: "selected",
    impacts: [...BACKEND_COMPONENTS.filter((c) => !c.startsWith("grid.")), "oracle", "fingerprint", "run", "traces"],
    run: (s) => matchesOracle([["reference", s.reference]], [11, 12, 13].map((seed) => seededTrace(cfg, seed, 600))),
  },
  {
    id: "integration.seeded.grid", level: "integration", purpose: "invariant", policy: "selected",
    impacts: [...BACKEND_COMPONENTS.filter((c) => c !== "reference.scan"), "oracle", "fingerprint", "run", "traces"],
    run: (s) => matchesOracle([["grid", s.grid]], [11, 12, 13].map((seed) => seededTrace(cfg, seed, 600))),
  },
  {
    id: "stress.long-seeded", level: "integration", purpose: "exploratory", policy: "audit",
    impacts: ENGINE,
    run: (s) => matchesOracle(backends(s), [100, 101, 102].map((seed) => seededTrace(cfg, seed, 1000))),
  },

  // ---- diagnostic-only evidence
  {
    id: "diagnostic.first-divergence", level: "integration", purpose: "diagnostic", policy: "diagnostic",
    impacts: BACKEND_COMPONENTS, diagnoses: ["e2e.experiment", "integration.seeded.grid", "stress.long-seeded"],
    run(s) {
      for (const seed of FIXTURE_SEEDS) {
        const trace = seededTrace(cfg, seed, FIXTURE_LENGTH);
        const ref = runTrace(cfg, s.reference, trace).boundaries;
        const grid = runTrace(cfg, s.grid, trace).boundaries;
        const i = ref.findIndex((b, k) => JSON.stringify(b) !== JSON.stringify(grid[k]));
        if (i >= 0) {
          throw new Error(`${trace.name} #${i} ${ref[i]!.command.op}: reference ${JSON.stringify(ref[i])} grid ${JSON.stringify(grid[i])}`);
        }
      }
    },
  },
  {
    id: "diagnostic.grid-query-sweep", level: "unit", purpose: "diagnostic", policy: "diagnostic",
    impacts: ["grid.query", "grid.index", "command.query"],
    diagnoses: ["integration.seeded.grid", "integration.lifecycle", "e2e.experiment"],
    run(s) {
      // Entities on every point of the 6..9 square straddling the first cell corner.
      const inserts: Command[] = [];
      for (let y = 6; y <= 9; y++) for (let x = 6; x <= 9; x++) inserts.push(ins(y * 100 + x, x, y));
      const backend = s.grid(cfg);
      inserts.forEach((c) => backend.apply(c));
      const spec = oracleState(inserts);
      for (const c of inserts) {
        for (let radius = 0; radius <= 4; radius++) {
          const cmd = q((c as { id: number }).id, radius);
          deepStrictEqual(backend.apply(cmd), oracleStep(cfg, spec, cmd).outcome, JSON.stringify(cmd));
        }
      }
    },
  },

  // ---- end-to-end
  {
    id: "e2e.experiment", level: "e2e", purpose: "acceptance", policy: "selected",
    impacts: [...ENGINE, "experiment"], dominates: INTEGRATION,
    run(s) {
      const r = runExperiment(cfg, { reference: s.reference, grid: s.grid });
      const counts = Object.entries(r.violations).map(([n, v]) => `${n}=${v.length}`).join(" ");
      ok(r.ok, `violations ${counts}; divergent [${r.divergent}]; nondeterministic [${r.nondeterministic}]`);
    },
  },
  {
    id: "e2e.cli-check", level: "e2e", purpose: "acceptance", policy: "selected",
    impacts: ["cli", "experiment"],
    run() {
      // Exercises the shipped CLI, so it always sees the real backends, never an injected subject.
      const p = Bun.spawnSync([process.execPath, "run", join(import.meta.dir, "..", "cli.ts")]);
      const out = p.stdout.toString();
      equal(p.exitCode, 0, out.slice(-400));
      ok(out.trimEnd().endsWith("OK"));
    },
  },
];

/** Repo paths → impacted components. Paths matching nothing impact every component (conservative). */
export const FILE_IMPACTS: [prefix: string, components: readonly Component[]][] = [
  ["src/world/model.ts", COMPONENTS],
  ["src/world/oracle.ts", ["oracle", "fingerprint"]],
  ["src/world/backends.ts", BACKEND_COMPONENTS],
  ["src/world/traces.ts", ["traces"]],
  ["src/world/run.ts", ["run"]],
  ["src/world/experiment.ts", ["experiment"]],
  ["src/cli.ts", ["cli"]],
  ["ROADMAP.md", []],
  ["AGENTS.md", []],
  ["renovate.json", []],
  [".github/", []],
];
