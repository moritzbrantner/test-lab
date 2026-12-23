import { expect, test } from "bun:test";

import { engines, findBug, readNumber } from "../../lib/engines";
import { campaigns, changeLabels, defectLabels } from "../../lib/selection";

test("the planted bugs are found for many histories, and the correct engine is never blamed", () => {
  for (let history = 1; history <= 20; history++) {
    expect(engines.map((engine) => findBug(engine, history) !== undefined)).toEqual([
      true,
      true,
      false,
    ]);
  }
});

test("every committed bug and change has a name on the page", () => {
  expect(campaigns.map(({ defect }) => defect)).toEqual(Object.keys(defectLabels));
  for (const { runs } of campaigns) {
    expect(runs.map(({ declared }) => declared)).toEqual(Object.keys(changeLabels));
  }
});

test("a number from the address is used only when it is allowed", () => {
  expect(readNumber("3", 5, 1)).toBe(3);
  for (const value of [undefined, null, "", "0", "6", "-1", "1.5", "x"]) {
    expect(readNumber(value, 5, 1)).toBe(1);
  }
});
