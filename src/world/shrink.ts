// Finds a failing command history and cuts it down to the commands that matter.

import type { BackendFactory, Command, WorldConfig } from "./model.ts";
import { runTrace, type Violation } from "./run.ts";
import type { Trace } from "./traces.ts";

export interface Counterexample {
  /** Commands up to and including the first wrong answer in the original history. */
  foundAt: number;
  /** No single command can be left out without losing the failure. */
  commands: Command[];
  /** The wrong answer after the last remaining command. */
  violations: Violation[];
  /** Histories replayed while shrinking. */
  attempts: number;
}

/** Shrinks the first failure of `trace`, or returns undefined when every answer is right. */
export function shrink(config: WorldConfig, factory: BackendFactory, trace: Trace): Counterexample | undefined {
  let attempts = 0;
  const firstFailure = (commands: Command[]) => {
    attempts++;
    return runTrace(config, factory, { name: trace.name, commands }).violations[0]?.index;
  };
  const first = firstFailure(trace.commands);
  if (first === undefined) return undefined;
  let commands = trace.commands.slice(0, first + 1);
  // Leave out large chunks first, then smaller ones, until no single command can go.
  for (let size = Math.ceil(commands.length / 2); ; ) {
    let removed = false;
    for (let start = commands.length - size; start > -size; start -= size) {
      const rest = commands.toSpliced(Math.max(0, start), size + Math.min(0, start));
      const failure = firstFailure(rest);
      if (failure === undefined) continue;
      commands = rest.slice(0, failure + 1);
      start = Math.min(start, commands.length);
      removed = true;
    }
    if (size > 1) size = Math.ceil(size / 2);
    else if (!removed) break;
  }
  const { violations } = runTrace(config, factory, { name: trace.name, commands });
  return { foundAt: first + 1, commands, violations, attempts };
}
