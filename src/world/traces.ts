// Fixed scripted traces plus fixed-seed generated traces.

import type { Command, WorldConfig } from "./model.ts";

export interface Trace {
  name: string;
  commands: Command[];
}

const ins = (id: number, x: number, y: number, vx = 0, vy = 0): Command => ({ op: "insert", id, x, y, vx, vy });
const q = (id: number, radius: number): Command => ({ op: "query-neighbors", id, radius });
const tick: Command = { op: "tick" };

export function scriptedTraces(config: WorldConfig): Trace[] {
  const edge = config.size - 1;
  return [
    {
      name: "lifecycle",
      commands: [
        ins(1, 10, 10), ins(2, 11, 10), ins(3, 20, 20), ins(4, 9, 9),
        q(1, 2), q(1, 15), q(3, 1),
        { op: "move", id: 3, x: 12, y: 11 }, q(1, 3),
        { op: "remove", id: 2 }, q(1, 3), q(4, 64),
      ],
    },
    {
      name: "empty-world",
      commands: [tick, q(0, 5), { op: "remove", id: 0 }, { op: "move", id: 0, x: 1, y: 1 }, tick, tick],
    },
    {
      name: "duplicate-ids",
      commands: [ins(7, 1, 1), ins(7, 2, 2), q(7, 5), { op: "remove", id: 7 }, ins(7, 3, 3), q(7, 0), ins(7, 3, 3, 1, 1)],
    },
    {
      name: "invalid-mutations",
      commands: [
        ins(-1, 0, 0), ins(1.5, 0, 0), ins(1, -1, 0), ins(1, 0, config.size), ins(1, 0.5, 0),
        ins(1, 0, 0, config.maxSpeed + 1, 0), ins(1, 0, 0, 0, -config.maxSpeed - 1),
        ins(1, 0, 0), { op: "move", id: 1, x: config.size, y: 0 }, { op: "move", id: 2, x: 0, y: 0 },
        q(1, -1), q(1, 0.5), { op: "remove", id: -3 }, { op: "remove", id: 1 }, { op: "remove", id: 1 },
      ],
    },
    {
      name: "repeated-tick",
      commands: [
        ins(1, 0, 0, config.maxSpeed, 1), ins(2, edge, edge, -config.maxSpeed, -config.maxSpeed),
        ins(3, 5, edge, 0, config.maxSpeed), ins(4, 5, 5),
        ...Array.from({ length: 3 * config.size }, (_, i) => (i % 16 === 15 ? q(4, config.size) : tick)),
      ],
    },
  ];
}

/** mulberry32: tiny deterministic PRNG. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Commands draw ids from a small pool so duplicates and unknown ids occur
 * naturally; ~5% of coordinates fall just outside the world.
 */
export function seededTrace(config: WorldConfig, seed: number, length: number, idPool = 48): Trace {
  const r = rng(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const coord = () => (r() < 0.05 ? (r() < 0.5 ? -1 : config.size) : int(0, config.size - 1));
  const speed = () => int(-config.maxSpeed, config.maxSpeed);
  const commands: Command[] = [];
  for (let i = 0; i < length; i++) {
    const p = r();
    const id = int(0, idPool - 1);
    if (p < 0.35) commands.push({ op: "insert", id, x: coord(), y: coord(), vx: speed(), vy: speed() });
    else if (p < 0.45) commands.push({ op: "remove", id });
    else if (p < 0.6) commands.push({ op: "move", id, x: coord(), y: coord() });
    else if (p < 0.85) commands.push({ op: "query-neighbors", id, radius: int(0, 12) });
    else commands.push({ op: "tick" });
  }
  return { name: `seeded-${seed}`, commands };
}

export const FIXTURE_SEEDS = [1, 2, 3, 0x7e57];
export const FIXTURE_LENGTH = 400;

export function fixtureTraces(config: WorldConfig): Trace[] {
  return [...scriptedTraces(config), ...FIXTURE_SEEDS.map((s) => seededTrace(config, s, FIXTURE_LENGTH))];
}
