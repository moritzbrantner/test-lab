// Deliberately incorrect backend: the grid only scans the entity's own cell,
// so neighbors and contacts across a cell border are lost.

import { GridWorld } from "../../src/world/backends.ts";

export class BrokenGridWorld extends GridWorld {
  override readonly name = "broken-grid";

  protected override cellSpan(c: number): [number, number] {
    const cell = Math.floor(c / this.cellSize);
    return [cell, cell];
  }
}
