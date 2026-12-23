import { expect, test } from "bun:test";
import { GridWorld, ReferenceWorld } from "../src/world/backends.ts";
import { type BackendFactory, DEFAULT_CONFIG } from "../src/world/model.ts";
import { runTrace } from "../src/world/run.ts";
import { shrink } from "../src/world/shrink.ts";
import { seededTrace } from "../src/world/traces.ts";
import { BrokenGridWorld } from "./fixtures/broken-grid.ts";
import { StaleMoveGridWorld } from "./fixtures/stale-move-grid.ts";

const config = DEFAULT_CONFIG;
const defects: [string, BackendFactory, number][] = [
  ["cell border", (c) => new BrokenGridWorld(c), 2],
  // Two entities and one move are the least that can show a stale index.
  ["stale move", (c) => new StaleMoveGridWorld(c), 3],
];

test.each(defects)("%s: shrunk histories fail, and no command can be left out", (_, factory, least) => {
  for (let seed = 1; seed <= 25; seed++) {
    const trace = seededTrace(config, seed, 400);
    const found = shrink(config, factory, trace);
    if (!found) throw new Error(`seed ${seed} missed the defect`);
    const { commands, violations, foundAt } = found;
    const violationsOf = (list: typeof commands) => runTrace(config, factory, { name: trace.name, commands: list }).violations;
    expect(violationsOf(trace.commands)[0]!.index + 1).toBe(foundAt);
    expect(violations.every((v) => v.index === commands.length - 1)).toBe(true);
    expect(violations.length).toBeGreaterThan(0);
    for (const index of commands.keys()) expect(violationsOf(commands.toSpliced(index, 1))).toEqual([]);
    // Shrinking only leaves commands out, so the rest keep their order.
    let at = 0;
    for (const command of trace.commands) if (command === commands[at]) at++;
    expect(at).toBe(commands.length);
    expect(commands.length).toBeGreaterThanOrEqual(least);
    expect(commands.length).toBeLessThanOrEqual(12);
  }
});

test("a correct engine has nothing to shrink", () => {
  for (const factory of [(c) => new GridWorld(c), (c) => new ReferenceWorld(c)] as BackendFactory[]) {
    expect(shrink(config, factory, seededTrace(config, 1, 400))).toBeUndefined();
  }
});
