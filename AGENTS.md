# Test Lab agent notes

Experiments toward the plan in `ROADMAP.md`. Keep each experiment small and
repo-local; do not grow a general testing framework (see Milestone 10).

## Toolchain

Bun (latest stable) + TypeScript. The experiments have no runtime dependencies. The website in `web/` has its own.

- `bun install`
- `bun run test` — focused unit/behavior tests
- `bun run check` — runs the fixture experiment; exits nonzero on any wrong result
  (`--out <dir>` writes per-backend JSON-lines evidence)
- `bun run typecheck`
- `bun scripts/performance.ts check` compares what selection runs and finds with
  `.performance/results.json`. Run `update` only for an intended change and explain it in the pull request.
- `cd web && bun install && bun run check && bun run test:browser` — the website
- `bun run lab <list|run <id>|frontier --changed a,b|audit|compare --changed a,b|diagnose <id>|selector-check> [--json]`
  — M1/M2 adaptive validation over the evidence corpus; `--changed` takes components or repo paths.
  `compare --actual a,b` classifies selector misses against the true change; `--emit-regression <id>`
  prints them as a `SELECTOR_REGRESSIONS` case. Cost is counted in backend operations, never time.

## Layout

- `src/world/` — stateful command engine experiment (#12): `model.ts` (contract),
  `oracle.ts` (independent spec over snapshots), `backends.ts` (reference + grid),
  `traces.ts`, `run.ts`, `shrink.ts` (cuts a failing history down to the commands that matter), `experiment.ts`. This engine is the test subject that M1 (#1) reuses.
- `src/validation/` — M1 (#1): `model.ts` (level/purpose/policy metadata), `corpus.ts`
  (~30 tests over the world engine with impacts/dominates/diagnoses, plus path→component map),
  `select.ts` (FRONTIER, DIAGNOSE, AUDIT, FRONTIER-vs-AUDIT comparison with detection stages,
  metrics and selector-miss classes, M2 #2), `regressions.ts` (selector ratchets: a change must
  reach given evidence; checked by `selector-check` and `bun test`). Corpus tests take the
  subject (backends) as input so defective fixtures are validated the same way.
- `test/` — tests; deliberately defective backends live only in `test/fixtures/`.

- `web/` — the website, on the stack shared by all labs: a Next.js static export with React,
  TypeScript, Tailwind 4 and `@moritzbrantner/ui`. The shared frame is described in
  [project sites](https://github.com/moritzbrantner/ui/blob/main/docs/project-sites.md). It imports the
  engine, the shrinker and the committed results. Do not reimplement them there.
  `web/test/journeys/model.ts` states what visitors can do and must see, and imports nothing from the
  site. Playwright runs journeys generated from it, so extend the model with each new page or control.

## Conventions

- Determinism: fixed seeds, no clocks or network in evidence; evidence must replay byte-identically.
- The oracle shares only data types with backends, never code.
