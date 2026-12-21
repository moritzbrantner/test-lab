// Observable contract shared by every backend and the oracle: commands,
// outcomes and authoritative snapshots. No behavior lives here.

export type EntityId = number;

export type Command =
  | { op: "insert"; id: EntityId; x: number; y: number; vx: number; vy: number }
  | { op: "remove"; id: EntityId }
  | { op: "move"; id: EntityId; x: number; y: number }
  | { op: "query-neighbors"; id: EntityId; radius: number }
  | { op: "tick" };

export type ErrorCode =
  | "invalid-id"
  | "duplicate-id"
  | "unknown-id"
  | "invalid-position"
  | "invalid-velocity"
  | "invalid-radius";

/** `neighbors` is present only for query-neighbors. */
export type Outcome =
  | { ok: true; neighbors?: EntityId[] }
  | { ok: false; error: ErrorCode };

export interface EntityState {
  id: EntityId;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Authoritative world state: `step` counts ticks, entities are sorted by id. */
export interface Snapshot {
  step: number;
  entities: EntityState[];
}

export interface WorldConfig {
  /** Square world of `size` x `size` integer cells. */
  size: number;
  /** Largest absolute velocity component; must be <= size - 1. */
  maxSpeed: number;
  /** Two entities are in local contact when their squared distance <= contactRadius². */
  contactRadius: number;
}

export const DEFAULT_CONFIG: WorldConfig = { size: 64, maxSpeed: 3, contactRadius: 2 };

export interface Backend {
  readonly name: string;
  apply(command: Command): Outcome;
  snapshot(): Snapshot;
  /** Number of unordered entity pairs in local contact. */
  contacts(): number;
}

export type BackendFactory = (config: WorldConfig) => Backend;
