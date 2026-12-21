// `bun run check [--out <dir>]`: run the fixture experiment, exit 1 on any wrong result.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runExperiment } from "./world/experiment.ts";
import { DEFAULT_CONFIG } from "./world/model.ts";

const outFlag = process.argv.indexOf("--out");
const outDir = outFlag >= 0 ? process.argv[outFlag + 1] : undefined;

const result = runExperiment(DEFAULT_CONFIG);

for (const [name, text] of Object.entries(result.evidence)) {
  const lines = text.trimEnd().split("\n");
  const last = new Map<string, { totalEntities: number; activeEntities: number; localContacts: number; step: number; fingerprint: string }>();
  for (const line of lines) {
    const b = JSON.parse(line);
    last.set(b.trace, b);
  }
  console.log(`${name}: ${lines.length} boundaries, ${result.violations[name]!.length} oracle violations`);
  for (const [trace, b] of last) {
    console.log(
      `  ${trace.padEnd(18)} step=${b.step} total=${b.totalEntities} active=${b.activeEntities} contacts=${b.localContacts} fp=${b.fingerprint}`,
    );
  }
  for (const v of result.violations[name]!.slice(0, 5)) console.log(`  violation ${JSON.stringify(v)}`);
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, `${name}.jsonl`), text);
  }
}
if (result.divergent.length) console.log(`divergent from reference: ${result.divergent.join(", ")}`);
if (result.nondeterministic.length) console.log(`nondeterministic replay: ${result.nondeterministic.join(", ")}`);
console.log(result.ok ? "OK" : "FAIL");
process.exit(result.ok ? 0 : 1);
