// Two interchangeable backends over the same command contract:
// an exhaustive reference and a uniform-grid spatially indexed candidate.

import type { Backend, Command, EntityId, EntityState, ErrorCode, Outcome, Snapshot, WorldConfig } from "./model.ts";

const safeInt = Number.isSafeInteger;

/** Shared command handling; subclasses own neighbor search and index upkeep. */
abstract class MapWorld implements Backend {
  abstract readonly name: string;
  protected readonly entities = new Map<EntityId, EntityState>();
  protected step = 0;

  constructor(protected readonly config: WorldConfig) {}

  protected abstract indexInsert(e: EntityState): void;
  protected abstract indexRemove(e: EntityState): void;
  /** Ids of other entities within `radius` of `self` (any order). */
  protected abstract near(self: EntityState, radius: number): EntityId[];
  abstract contacts(): number;

  private inWorld(n: number) {
    return safeInt(n) && n >= 0 && n < this.config.size;
  }

  private checkId(id: EntityId, mustExist: boolean): ErrorCode | undefined {
    if (!safeInt(id) || id < 0) return "invalid-id";
    if (mustExist && !this.entities.has(id)) return "unknown-id";
    return undefined;
  }

  apply(cmd: Command): Outcome {
    const err = (error: ErrorCode): Outcome => ({ ok: false, error });
    switch (cmd.op) {
      case "insert": {
        const bad = this.checkId(cmd.id, false);
        if (bad) return err(bad);
        if (this.entities.has(cmd.id)) return err("duplicate-id");
        if (!this.inWorld(cmd.x) || !this.inWorld(cmd.y)) return err("invalid-position");
        const speedOk = (v: number) => safeInt(v) && Math.abs(v) <= this.config.maxSpeed;
        if (!speedOk(cmd.vx) || !speedOk(cmd.vy)) return err("invalid-velocity");
        const e = { id: cmd.id, x: cmd.x, y: cmd.y, vx: cmd.vx, vy: cmd.vy };
        this.entities.set(e.id, e);
        this.indexInsert(e);
        return { ok: true };
      }
      case "remove": {
        const bad = this.checkId(cmd.id, true);
        if (bad) return err(bad);
        const e = this.entities.get(cmd.id)!;
        this.indexRemove(e);
        this.entities.delete(cmd.id);
        return { ok: true };
      }
      case "move": {
        const bad = this.checkId(cmd.id, true);
        if (bad) return err(bad);
        if (!this.inWorld(cmd.x) || !this.inWorld(cmd.y)) return err("invalid-position");
        const e = this.entities.get(cmd.id)!;
        this.indexRemove(e);
        e.x = cmd.x;
        e.y = cmd.y;
        this.indexInsert(e);
        return { ok: true };
      }
      case "query-neighbors": {
        const bad = this.checkId(cmd.id, true);
        if (bad) return err(bad);
        if (!safeInt(cmd.radius) || cmd.radius < 0) return err("invalid-radius");
        const self = this.entities.get(cmd.id)!;
        const dist = (id: EntityId) => {
          const o = this.entities.get(id)!;
          return (o.x - self.x) ** 2 + (o.y - self.y) ** 2;
        };
        const neighbors = this.near(self, cmd.radius).sort((a, b) => dist(a) - dist(b) || a - b);
        return { ok: true, neighbors };
      }
      case "tick": {
        const max = this.config.size - 1;
        for (const e of this.entities.values()) {
          if (e.vx === 0 && e.vy === 0) continue;
          this.indexRemove(e);
          e.x += e.vx;
          if (e.x < 0 || e.x > max) {
            e.x = e.x < 0 ? -e.x : 2 * max - e.x;
            e.vx = -e.vx;
          }
          e.y += e.vy;
          if (e.y < 0 || e.y > max) {
            e.y = e.y < 0 ? -e.y : 2 * max - e.y;
            e.vy = -e.vy;
          }
          this.indexInsert(e);
        }
        this.step++;
        return { ok: true };
      }
    }
  }

  snapshot(): Snapshot {
    const entities = [...this.entities.values()].map((e) => ({ ...e })).sort((a, b) => a.id - b.id);
    return { step: this.step, entities };
  }
}

/** Exhaustive scans over every entity; intentionally straightforward. */
export class ReferenceWorld extends MapWorld {
  readonly name = "reference";
  protected indexInsert() {}
  protected indexRemove() {}

  protected near(self: EntityState, radius: number): EntityId[] {
    const out: EntityId[] = [];
    for (const o of this.entities.values()) {
      if (o.id !== self.id && (o.x - self.x) ** 2 + (o.y - self.y) ** 2 <= radius * radius) out.push(o.id);
    }
    return out;
  }

  contacts(): number {
    const all = [...this.entities.values()];
    let n = 0;
    for (const a of all) {
      for (const b of all) {
        if (a.id < b.id && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= this.config.contactRadius ** 2) n++;
      }
    }
    return n;
  }
}

/** Uniform grid of `cellSize` cells; queries scan only overlapping cells. */
export class GridWorld extends MapWorld {
  readonly name: string = "grid";
  private readonly cells = new Map<number, Set<EntityId>>();
  private readonly cols: number;

  constructor(
    config: WorldConfig,
    protected readonly cellSize = 8,
  ) {
    super(config);
    this.cols = Math.ceil(config.size / cellSize);
  }

  private key(x: number, y: number) {
    return Math.floor(y / this.cellSize) * this.cols + Math.floor(x / this.cellSize);
  }

  protected indexInsert(e: EntityState) {
    const k = this.key(e.x, e.y);
    let cell = this.cells.get(k);
    if (!cell) this.cells.set(k, (cell = new Set()));
    cell.add(e.id);
  }

  protected indexRemove(e: EntityState) {
    const k = this.key(e.x, e.y);
    const cell = this.cells.get(k)!;
    cell.delete(e.id);
    if (cell.size === 0) this.cells.delete(k);
  }

  /** Inclusive cell index range covering [c - radius, c + radius]. */
  protected cellSpan(c: number, radius: number): [number, number] {
    const lo = Math.max(0, c - radius);
    const hi = Math.min(this.config.size - 1, c + radius);
    return [Math.floor(lo / this.cellSize), Math.floor(hi / this.cellSize)];
  }

  protected near(self: EntityState, radius: number): EntityId[] {
    const out: EntityId[] = [];
    const [cx0, cx1] = this.cellSpan(self.x, radius);
    const [cy0, cy1] = this.cellSpan(self.y, radius);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        for (const id of this.cells.get(cy * this.cols + cx) ?? []) {
          const o = this.entities.get(id)!;
          if (id !== self.id && (o.x - self.x) ** 2 + (o.y - self.y) ** 2 <= radius * radius) out.push(id);
        }
      }
    }
    return out;
  }

  contacts(): number {
    let n = 0;
    for (const e of this.entities.values()) {
      for (const id of this.near(e, this.config.contactRadius)) if (e.id < id) n++;
    }
    return n;
  }
}
