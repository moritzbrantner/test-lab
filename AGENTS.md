# Test Lab agent notes

Experiments toward the plan in `ROADMAP.md`. Keep each experiment small and
repo-local; do not grow a general testing framework (see Milestone 10).

## Toolchain

Bun (latest stable) + TypeScript, no runtime dependencies.

- `bun install`
- `bun test` — focused unit/behavior tests
- `bun run check` — runs the fixture experiment; exits nonzero on any wrong result
  (`--out <dir>` writes per-backend JSON-lines evidence)
- `bun run typecheck`

## Layout

- `src/world/` — stateful command engine experiment (#12): `model.ts` (contract),
  `oracle.ts` (independent spec over snapshots), `backends.ts` (reference + grid),
  `traces.ts`, `run.ts`, `experiment.ts`. This engine is the test subject that M1 (#1) reuses.
- `test/` — tests; deliberately defective backends live only in `test/fixtures/`.

## Conventions

- Determinism: fixed seeds, no clocks or network in evidence; evidence must replay byte-identically.
- The oracle shares only data types with backends, never code.
