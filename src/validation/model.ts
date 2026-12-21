// Evidence metadata for the M1 adaptive-validation prototype. Level, purpose
// and execution policy are independent axes (see ROADMAP.md "Core model").

import type { BackendFactory } from "../world/model.ts";

export type Level = "unit" | "integration" | "e2e";

export type Purpose = "development" | "acceptance" | "regression" | "invariant" | "diagnostic" | "exploratory";

/**
 * mandatory: always in FRONTIER. selected: in FRONTIER when impacted and not dominated.
 * diagnostic: only DIAGNOSE and AUDIT. audit: only AUDIT (and DIAGNOSE when linked).
 */
export type Policy = "mandatory" | "selected" | "diagnostic" | "audit";

/** Behavior units of the world engine whose changes make evidence relevant. */
export const COMPONENTS = [
  "oracle",
  "fingerprint",
  "command.validate",
  "command.insert",
  "command.remove",
  "command.move",
  "command.query",
  "command.tick",
  "reference.scan",
  "grid.index",
  "grid.query",
  "traces",
  "run",
  "experiment",
  "cli",
] as const;

export type Component = (typeof COMPONENTS)[number];

/** The system under validation: the two world-engine backends from #12. */
export interface Subject {
  reference: BackendFactory;
  grid: BackendFactory;
}

export interface EvidenceTest {
  id: string;
  level: Level;
  purpose: Purpose;
  policy: Policy;
  impacts: readonly Component[];
  /** After this test passes, these tests add too little to run synchronously in FRONTIER. */
  dominates?: readonly string[];
  /** This test helps localize failures of these tests. */
  diagnoses?: readonly string[];
  /** Throws on failure. Must not depend on any other test having run. */
  run(subject: Subject): void;
}
