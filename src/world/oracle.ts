// Independent correctness oracle: a pure specification over snapshots.
// It shares only the data contract with the backends, never their code.

import type { Command, EntityState, Outcome, Snapshot, WorldConfig } from "./model.ts";

export interface OracleStep {
  outcome: Outcome;
  next: Snapshot;
}

export const EMPTY_SNAPSHOT: Snapshot = { step: 0, entities: [] };

const isInt = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n);
const validId = (id: unknown) => isInt(id) && id >= 0;
const inWorld = (c: WorldConfig, n: unknown) => isInt(n) && n >= 0 && n < c.size;
const validSpeed = (c: WorldConfig, n: unknown) => isInt(n) && Math.abs(n) <= c.maxSpeed;

const fail = (s: Snapshot, error: Extract<Outcome, { ok: false }>["error"]): OracleStep => ({
  outcome: { ok: false, error },
  next: s,
});

export function oracleStep(config: WorldConfig, s: Snapshot, cmd: Command): OracleStep {
  const find = (id: number) => s.entities.find((e) => e.id === id);
  switch (cmd.op) {
    case "insert": {
      if (!validId(cmd.id)) return fail(s, "invalid-id");
      if (find(cmd.id)) return fail(s, "duplicate-id");
      if (!inWorld(config, cmd.x) || !inWorld(config, cmd.y)) return fail(s, "invalid-position");
      if (!validSpeed(config, cmd.vx) || !validSpeed(config, cmd.vy)) return fail(s, "invalid-velocity");
      const added: EntityState = { id: cmd.id, x: cmd.x, y: cmd.y, vx: cmd.vx, vy: cmd.vy };
      const entities = [...s.entities, added].sort((a, b) => a.id - b.id);
      return { outcome: { ok: true }, next: { step: s.step, entities } };
    }
    case "remove": {
      if (!validId(cmd.id)) return fail(s, "invalid-id");
      if (!find(cmd.id)) return fail(s, "unknown-id");
      return { outcome: { ok: true }, next: { step: s.step, entities: s.entities.filter((e) => e.id !== cmd.id) } };
    }
    case "move": {
      if (!validId(cmd.id)) return fail(s, "invalid-id");
      if (!find(cmd.id)) return fail(s, "unknown-id");
      if (!inWorld(config, cmd.x) || !inWorld(config, cmd.y)) return fail(s, "invalid-position");
      const entities = s.entities.map((e) => (e.id === cmd.id ? { ...e, x: cmd.x, y: cmd.y } : e));
      return { outcome: { ok: true }, next: { step: s.step, entities } };
    }
    case "query-neighbors": {
      if (!validId(cmd.id)) return fail(s, "invalid-id");
      const self = find(cmd.id);
      if (!self) return fail(s, "unknown-id");
      if (!isInt(cmd.radius) || cmd.radius < 0) return fail(s, "invalid-radius");
      const r2 = cmd.radius * cmd.radius;
      const neighbors = s.entities
        .filter((e) => e.id !== self.id)
        .map((e) => ({ id: e.id, d: (e.x - self.x) ** 2 + (e.y - self.y) ** 2 }))
        .filter((e) => e.d <= r2)
        .sort((a, b) => a.d - b.d || a.id - b.id)
        .map((e) => e.id);
      return { outcome: { ok: true, neighbors }, next: s };
    }
    case "tick": {
      const max = config.size - 1;
      // Advance one axis by its velocity, reflecting off the world edge.
      const axis = (p: number, v: number): [number, number] => {
        const n = p + v;
        if (n < 0) return [-n, -v];
        if (n > max) return [2 * max - n, -v];
        return [n, v];
      };
      const entities = s.entities.map((e) => {
        const [x, vx] = axis(e.x, e.vx);
        const [y, vy] = axis(e.y, e.vy);
        return { id: e.id, x, y, vx, vy };
      });
      return { outcome: { ok: true }, next: { step: s.step + 1, entities } };
    }
  }
}

/** Unordered pairs within the contact radius, by direct pairwise definition. */
export function oracleContacts(config: WorldConfig, s: Snapshot): number {
  const r2 = config.contactRadius ** 2;
  let count = 0;
  for (let i = 0; i < s.entities.length; i++) {
    for (let j = i + 1; j < s.entities.length; j++) {
      const a = s.entities[i]!;
      const b = s.entities[j]!;
      if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r2) count++;
    }
  }
  return count;
}

/** Canonical FNV-1a 64-bit fingerprint of a snapshot. */
export function fingerprint(s: Snapshot): string {
  const text = `${s.step}|${s.entities.map((e) => `${e.id},${e.x},${e.y},${e.vx},${e.vy}`).join(";")}`;
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}
