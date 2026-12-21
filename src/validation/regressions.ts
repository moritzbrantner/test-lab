// Regression protection for the selector itself (M2). A selector regression is
// a pure metadata check: for a change, FRONTIER must reach some evidence —
// select it, or reach it through DIAGNOSE edges from a selected test. It runs
// nothing, so it is deterministic and cheap, and it ratchets the corpus
// metadata along with the software.

import type { Component, EvidenceTest } from "./model.ts";
import { type Comparison, expansionsOf, type MissClass, resolveChanges, selectFrontier } from "./select.ts";

export interface SelectorRegression {
  id: string;
  /** Change inputs (components or repo paths), as `--changed` takes them. */
  changed: string[];
  /** Evidence FRONTIER must select or reach through DIAGNOSE edges for this change. */
  mustReach: string[];
  /** Selector-miss classes this case was reproduced from (empty for campaign ratchets). */
  classes: MissClass[];
  note: string;
}

/** Tests FRONTIER selects for `changed`, plus everything DIAGNOSE could expand to from them. */
export function reachable(corpus: EvidenceTest[], changed: Component[]): Set<string> {
  const reach = new Set(selectFrontier(corpus, changed).filter((d) => d.run).map((d) => d.id));
  const queue = [...reach];
  while (queue.length) {
    for (const [id] of expansionsOf(corpus, queue.shift()!)) {
      if (reach.has(id)) continue;
      reach.add(id);
      queue.push(id);
    }
  }
  return reach;
}

/** Cases whose required evidence FRONTIER no longer reaches (empty when the selector holds). */
export function checkRegressions(corpus: EvidenceTest[], cases: SelectorRegression[]): { id: string; unreached: string[] }[] {
  return cases
    .map((c) => {
      const reach = reachable(corpus, resolveChanges(c.changed));
      return { id: c.id, unreached: c.mustReach.filter((t) => !reach.has(t)) };
    })
    .filter((r) => r.unreached.length > 0);
}

/**
 * Turns the blocking selector failures of a comparison into one regression
 * case. The change is the ground truth when known, else the declared change.
 * Audit-policy evidence is left out: FRONTIER may defer it once anything else
 * detects the defect. Returns undefined when nothing is left to protect.
 */
export function regressionFromComparison(corpus: EvidenceTest[], c: Comparison, id: string, note = ""): SelectorRegression | undefined {
  const auditPolicy = new Set(corpus.filter((t) => t.policy === "audit").map((t) => t.id));
  const misses = c.detections.filter((d) => d.selector?.blocking && !auditPolicy.has(d.id));
  if (!misses.length) return undefined;
  return {
    id,
    changed: [...(c.actual ?? c.changed)],
    mustReach: misses.map((d) => d.id),
    classes: [...new Set(misses.map((d) => d.selector!.class))].sort(),
    note,
  };
}

/**
 * Ratchets for the world-engine corpus. Add cases with
 * `bun run lab compare --changed <declared> --actual <truth> --emit-regression <id>`
 * after fixing the metadata the miss exposed.
 */
export const SELECTOR_REGRESSIONS: SelectorRegression[] = [
  {
    id: "broken-cell-span",
    changed: ["grid.query"],
    mustReach: ["grid.neighbors-cell-border", "grid.contacts-cell-border", "integration.seeded.grid", "diagnostic.grid-query-sweep"],
    classes: [],
    note: "test/fixtures/broken-grid.ts: cross-cell queries must reach the cell-border ratchets",
  },
  {
    id: "stale-move-index",
    changed: ["grid.index"],
    mustReach: ["grid.neighbors-after-move", "integration.seeded.grid"],
    classes: [],
    note: "test/fixtures/stale-move-grid.ts: an index change must reach the move ratchet",
  },
  {
    id: "backend-file-change",
    changed: ["src/world/backends.ts"],
    mustReach: ["grid.neighbors-cell-border", "grid.neighbors-after-move", "reference.neighbors", "backend.tick-reflect"],
    classes: [],
    note: "a backends.ts edit must reach every backend unit ratchet",
  },
];
