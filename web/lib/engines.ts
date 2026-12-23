import { GridWorld } from "../../src/world/backends.ts";
import {
  type BackendFactory,
  type Command,
  DEFAULT_CONFIG,
  type Snapshot,
} from "../../src/world/model.ts";
import { EMPTY_SNAPSHOT, oracleStep } from "../../src/world/oracle.ts";
import type { Violation } from "../../src/world/run.ts";
import { type Counterexample, shrink } from "../../src/world/shrink.ts";
import { seededTrace } from "../../src/world/traces.ts";
import { BrokenGridWorld } from "../../test/fixtures/broken-grid.ts";
import { StaleMoveGridWorld } from "../../test/fixtures/stale-move-grid.ts";

export const config = DEFAULT_CONFIG;
export const historyLength = 400;

export type Engine = { id: string; label: string; description: string; create: BackendFactory };

export const engines: Engine[] = [
  {
    id: "cell-border",
    label: "Misses the next cell",
    description:
      "To find neighbors fast, this engine sorts everything into square cells. It then only looks in one of them.",
    create: (world) => new BrokenGridWorld(world),
  },
  {
    id: "stale-move",
    label: "Forgets a move",
    description:
      "This engine changes where something is, but leaves it filed under the cell it came from.",
    create: (world) => new StaleMoveGridWorld(world),
  },
  {
    id: "correct",
    label: "Correct engine",
    description: "This engine looks in every cell it should. Random commands find nothing.",
    create: (world) => new GridWorld(world),
  },
];

export function findBug(engine: Engine, history: number): Counterexample | undefined {
  return shrink(config, engine.create, seededTrace(config, history, historyLength));
}

/** What the world must look like after each command, by the written rules. */
export function correctStates(commands: Command[]): Snapshot[] {
  let state = EMPTY_SNAPSHOT;
  return commands.map((command) => (state = oracleStep(config, state, command).next));
}

export function describeCommand(command: Command): string {
  switch (command.op) {
    case "insert":
      return `Add #${command.id} at ${command.x}, ${command.y}, moving by ${command.vx}, ${command.vy}`;
    case "remove":
      return `Remove #${command.id}`;
    case "move":
      return `Put #${command.id} at ${command.x}, ${command.y}`;
    case "query-neighbors":
      return `Who is within distance ${command.radius} of #${command.id}?`;
    case "tick":
      return "Everything moves once";
  }
}

type Answer = { ok: boolean; neighbors?: number[]; error?: string };

function describeAnswer(value: unknown): string {
  const { ok, neighbors, error } = value as Answer;
  if (!ok) return error ?? "an error";
  if (!neighbors) return "done";
  return neighbors.length ? neighbors.map((id) => `#${id}`).join(", ") : "nobody";
}

export function describeViolation({ field, expected, actual }: Violation): string {
  switch (field) {
    case "outcome":
      return `The answer should be ${describeAnswer(expected)}. The engine says ${describeAnswer(actual)}.`;
    case "contacts":
      return `Pairs that touch should be ${String(expected)}. The engine counts ${String(actual)}.`;
    case "crash":
      return "The engine crashes.";
    case "snapshot":
      return "Something is in the wrong place.";
  }
}

/** A number from the address, used only when it is between 1 and `last`. */
export function readNumber(value: string | null | undefined, last: number, otherwise: number) {
  const number = /^[1-9]\d*$/.test(value ?? "") ? Number(value) : otherwise;
  return number <= last ? number : otherwise;
}
