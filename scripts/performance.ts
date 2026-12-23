// What selecting tests costs and misses, for every planted defect and declared change.
//
//   bun scripts/performance.ts check          compare with the committed results
//   bun scripts/performance.ts update         rewrite them after an intended change
//   bun scripts/performance.ts evidence DIR   write one Performance Evidence document per run
//
// Every value is a count of tests or engine operations, never a time.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CORPUS } from "../src/validation/corpus.ts";
import type { Component, Subject } from "../src/validation/model.ts";
import { audit, compare, frontier } from "../src/validation/select.ts";
import { GridWorld, ReferenceWorld } from "../src/world/backends.ts";
import { BrokenGridWorld } from "../test/fixtures/broken-grid.ts";
import { StaleMoveGridWorld } from "../test/fixtures/stale-move-grid.ts";

const root = join(import.meta.dir, "..");
const committed = join(root, ".performance/results.json");
const reference: Subject["reference"] = (c) => new ReferenceWorld(c);
const DEFECTS: { id: string; actual: Component[]; grid: Subject["grid"] }[] = [
  { id: "cell-border", actual: ["grid.query"], grid: (c) => new BrokenGridWorld(c) },
  { id: "stale-move", actual: ["grid.index"], grid: (c) => new StaleMoveGridWorld(c) },
  { id: "none", actual: ["grid.query"], grid: (c) => new GridWorld(c) },
];
const DECLARED = ["grid.query", "grid.index", "ROADMAP.md"];

function measure() {
  return DEFECTS.map(({ id, actual, grid }) => {
    const lab = { corpus: CORPUS, subject: { reference, grid } };
    const all = audit(lab);
    const runs = DECLARED.map((declared) => {
      const selected = frontier(lab, [declared]);
      const { agree, metrics, detections } = compare(CORPUS, selected, all, actual);
      return {
        declared,
        agree,
        metrics,
        detections: detections.map((d) => ({ id: d.id, stage: d.stage, miss: d.selector?.class ?? null })),
        decisions: selected.decisions.map((d) => ({ id: d.id, kind: d.kind, status: d.status ?? null })),
      };
    });
    const tests = all.decisions.map((d) => ({ id: d.id, status: d.status!, cost: d.cost! }));
    return { defect: id, tests, runs };
  });
}
type Results = ReturnType<typeof measure>;

const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: root }).stdout.toString().trim();
const sha256 = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
const count = (name: string, value: number) => ({ name, value, unit: "count", measurement_type: "counter" });

function writeEvidence(results: Results, directory: string) {
  mkdirSync(directory, { recursive: true });
  const source = {
    repository: "https://github.com/moritzbrantner/test-lab",
    revision: git("rev-parse", "HEAD"),
    dirty: git("status", "--porcelain") !== "",
  };
  const environment = {
    fingerprint: sha256(`${process.platform} ${process.arch} bun ${Bun.version}`),
    collector: { name: "test-lab-performance", version: "1.0.0" },
  };
  const code = readFileSync(import.meta.path, "utf8");
  for (const { defect, runs } of results) {
    for (const { declared, metrics } of runs) {
      const id = `${defect}/${declared.toLowerCase()}`;
      const document = {
        schema_version: "1.0.0",
        scenario: { id: `test-lab/${id}`, workload: { id, hash: sha256(id + code) } },
        source,
        environment,
        measurements: {
          useful_work: [count("selection.failures_found", metrics.frontierFailures)],
          induced_work: [
            count("selection.tests_run", metrics.frontierSelected),
            count("selection.engine_operations", metrics.frontierCost),
          ],
          outcomes: [],
        },
      };
      writeFileSync(join(directory, `${id.replaceAll("/", "-")}.json`), `${JSON.stringify(document, null, 2)}\n`);
    }
  }
}

const [mode, directory] = process.argv.slice(2);
if (!["check", "update"].includes(mode ?? "") && !(mode === "evidence" && directory)) {
  console.error("Usage: bun scripts/performance.ts check | update | evidence DIR");
  process.exit(2);
}
const results = measure();
const text = `${JSON.stringify(results, null, 2)}\n`;
if (mode === "update") writeFileSync(committed, text);
else if (mode === "evidence") writeEvidence(results, directory!);
else if (text !== readFileSync(committed, "utf8")) {
  const changed = join(process.env.RUNNER_TEMP ?? "/tmp", "test-lab-results.json");
  writeFileSync(changed, text);
  console.log(Bun.spawnSync(["git", "diff", "--no-index", committed, changed]).stdout.toString());
  console.log("Results changed. If intended, run `bun scripts/performance.ts update` and explain it in the pull request.");
  process.exit(1);
}
