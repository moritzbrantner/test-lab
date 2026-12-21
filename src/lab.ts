// `bun run lab <mode>`: adaptive validation over the world-engine corpus (M1).
//
//   list                          corpus with metadata
//   run <id>                      one test in isolation
//   frontier --changed <a,b,...>  impacted, non-dominated evidence (components or repo paths)
//   audit                         every test
//   compare --changed <a,b,...>   FRONTIER vs AUDIT; exits 1 on any selector miss
//   diagnose <id>                 expand a failing test into narrower evidence
//
// Add --json for machine-readable output. Exit code is 1 on any failure.

import { CORPUS } from "./validation/corpus.ts";
import type { Subject } from "./validation/model.ts";
import { audit, compare, corpusProblems, diagnose, frontier, type Report, runOne } from "./validation/select.ts";
import { BACKENDS } from "./world/experiment.ts";

const args = process.argv.slice(2);
const mode = args[0];
const json = args.includes("--json");
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const changed = () => {
  const v = flag("--changed");
  if (!v) throw new Error("--changed <component|path,...> is required");
  return v.split(",").filter(Boolean);
};

const subject: Subject = { reference: BACKENDS.reference!, grid: BACKENDS.grid! };
const lab = { corpus: CORPUS, subject };

const problems = corpusProblems(CORPUS);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(2);
}

function printReport(r: Report) {
  if (r.mode === "frontier") console.log(`changed: ${r.changed.join(", ") || "(none)"}`);
  for (const d of r.decisions) {
    const tag = d.run ? (d.status === "pass" ? "PASS" : "FAIL") : "skip";
    console.log(`${tag}  ${d.id.padEnd(30)} ${d.reason}`);
    if (d.message) console.log(`      ${d.message.replaceAll("\n", "\n      ")}`);
  }
  const ran = r.decisions.filter((d) => d.run).length;
  console.log(`${r.mode}: ran ${ran}/${r.decisions.length}, ${r.failures.length} failed`);
}

const out = (value: unknown, text: () => void) => (json ? console.log(JSON.stringify(value, null, 2)) : text());

switch (mode) {
  case "list":
    out(CORPUS.map(({ run: _, ...meta }) => meta), () => {
      for (const t of CORPUS) console.log(`${t.id.padEnd(30)} ${t.level.padEnd(11)} ${t.purpose.padEnd(11)} ${t.policy.padEnd(10)} ${t.impacts.join(",")}`);
    });
    break;
  case "run": {
    const t = CORPUS.find((x) => x.id === args[1]);
    if (!t) throw new Error(`unknown test ${args[1]}`);
    const r = runOne(t, subject);
    out({ id: t.id, ...r }, () => console.log(`${r.status.toUpperCase()} ${t.id}${r.message ? `\n${r.message}` : ""}`));
    process.exit(r.status === "pass" ? 0 : 1);
  }
  case "frontier":
  case "audit": {
    const r = mode === "audit" ? audit(lab) : frontier(lab, changed());
    out(r, () => printReport(r));
    process.exit(r.failures.length ? 1 : 0);
  }
  case "compare": {
    const c = compare(CORPUS, frontier(lab, changed()), audit(lab));
    out(c, () => {
      console.log(`frontier ran ${c.frontierRan}, audit ran ${c.auditRan}`);
      console.log(`frontier failures: ${c.frontierFailures.join(", ") || "none"}`);
      console.log(`audit failures: ${c.auditFailures.join(", ") || "none"}`);
      for (const k of c.covered) console.log(`covered ${k.id}: diagnose ${k.via} reaches it`);
      for (const id of c.deferred) console.log(`deferred ${id}: audit-only evidence`);
      for (const m of c.missed) console.log(`MISSED ${m.id}: ${m.reason}`);
      for (const id of c.inconsistent) console.log(`INCONSISTENT ${id}: failed in frontier, passed in audit`);
      console.log(c.agree ? "AGREE" : "DISAGREE");
    });
    process.exit(c.agree && !c.auditFailures.length ? 0 : 1);
  }
  case "diagnose": {
    const d = diagnose(lab, args[1] ?? "");
    out(d, () => {
      console.log(`${d.failed}: ${d.reproduced ? "reproduced" : "did not reproduce"}`);
      for (const e of d.expansions) {
        console.log(`${e.status === "pass" ? "PASS" : "FAIL"}  ${e.id.padEnd(30)} ${e.reason === "diagnoses" ? "diagnoses" : "dominated by"} ${e.from}`);
      }
      if (d.reproduced) console.log(`narrowest: ${d.narrowest.join(", ")}`);
    });
    process.exit(d.reproduced ? 1 : 0);
  }
  default:
    console.error("usage: bun run lab <list|run <id>|frontier --changed a,b|audit|compare --changed a,b|diagnose <id>> [--json]");
    process.exit(2);
}
