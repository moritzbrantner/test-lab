import { describe, expect, test } from "bun:test";
import { BACKENDS, runExperiment } from "../src/world/experiment.ts";
import { DEFAULT_CONFIG } from "../src/world/model.ts";
import { runTrace } from "../src/world/run.ts";
import { scriptedTraces, seededTrace } from "../src/world/traces.ts";
import { BrokenGridWorld } from "./fixtures/broken-grid.ts";

const config = DEFAULT_CONFIG;
const scripted = Object.fromEntries(scriptedTraces(config).map((t) => [t.name, t]));

describe.each(Object.keys(BACKENDS))("%s backend", (name) => {
  const factory = BACKENDS[name]!;

  test.each(Object.keys(scripted))("scripted trace %s matches the oracle", (trace) => {
    expect(runTrace(config, factory, scripted[trace]!).violations).toEqual([]);
  });

  test("seeded traces match the oracle", () => {
    for (const seed of [11, 12, 13]) {
      expect(runTrace(config, factory, seededTrace(config, seed, 600)).violations).toEqual([]);
    }
  });

  test("lifecycle queries are ordered by distance then id", () => {
    const run = runTrace(config, factory, scripted.lifecycle!);
    const queries = run.boundaries.filter((b) => b.command.op === "query-neighbors").map((b) => b.outcome);
    expect(queries).toEqual([
      { ok: true, neighbors: [2, 4] },
      { ok: true, neighbors: [2, 4, 3] },
      { ok: true, neighbors: [] },
      { ok: true, neighbors: [2, 4, 3] },
      { ok: true, neighbors: [4, 3] },
      { ok: true, neighbors: [1, 3] },
    ]);
  });

  test("invalid mutations report errors and leave state unchanged", () => {
    const run = runTrace(config, factory, scripted["invalid-mutations"]!);
    expect(run.boundaries.map((b) => (b.outcome.ok ? "ok" : b.outcome.error))).toEqual([
      "invalid-id", "invalid-id", "invalid-position", "invalid-position", "invalid-position",
      "invalid-velocity", "invalid-velocity", "ok", "invalid-position", "unknown-id",
      "invalid-radius", "invalid-radius", "invalid-id", "ok", "unknown-id",
    ]);
    expect(run.boundaries.at(-1)!.totalEntities).toBe(0);
  });

  test("repeated ticks keep entities in the world and count steps", () => {
    const run = runTrace(config, factory, scripted["repeated-tick"]!);
    const last = run.boundaries.at(-1)!;
    expect(last.step).toBe(run.boundaries.filter((b) => b.command.op === "tick").length);
    expect(last.activeEntities).toBe(3);
    expect(last.totalEntities).toBe(4);
  });
});

test("both backends produce byte-identical evidence, twice", () => {
  const result = runExperiment(config);
  expect(result.violations).toEqual({ reference: [], grid: [] });
  expect(result.divergent).toEqual([]);
  expect(result.nondeterministic).toEqual([]);
  expect(result.ok).toBe(true);
});

test("the oracle catches a deliberately broken backend", () => {
  const result = runExperiment(config, { ...BACKENDS, broken: (c) => new BrokenGridWorld(c) });
  expect(result.ok).toBe(false);
  expect(result.violations.broken!.length).toBeGreaterThan(0);
  expect(result.violations.broken!.some((v) => v.field === "outcome")).toBe(true);
  expect(result.violations.broken!.some((v) => v.field === "contacts")).toBe(true);
  expect(result.divergent).toEqual(["broken"]);
});
