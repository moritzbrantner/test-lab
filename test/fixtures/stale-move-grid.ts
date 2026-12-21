// Deliberately incorrect backend: `move` updates coordinates but leaves the
// entity indexed in its old cell, so later queries look in the wrong place.

import { GridWorld } from "../../src/world/backends.ts";
import type { Command, EntityState, Outcome } from "../../src/world/model.ts";

export class StaleMoveGridWorld extends GridWorld {
  override readonly name = "stale-move-grid";
  private moving = false;

  override apply(cmd: Command): Outcome {
    this.moving = cmd.op === "move";
    try {
      return super.apply(cmd);
    } finally {
      this.moving = false;
    }
  }

  protected override indexInsert(e: EntityState) {
    if (!this.moving) super.indexInsert(e);
  }

  protected override indexRemove(e: EntityState) {
    if (!this.moving) super.indexRemove(e);
  }
}
