# test-lab

Experiments on testing: how to find bugs, and how to keep many tests while running few of them for each change. The [roadmap](ROADMAP.md) has the plan.

## Website

[Test Lab](https://moritzbrantner.github.io/test-lab/) has two pages:

- [Find a bug](https://moritzbrantner.github.io/test-lab/) runs 400 random commands against an engine with a planted bug, compares every answer with an independent oracle, and shrinks the failure to the few commands that matter. It runs in your browser.
- [Choose tests](https://moritzbrantner.github.io/test-lab/selection/) shows which of 30 tests run for a change, why, and what running fewer misses. It shows committed results that CI reproduces.

## Development

```sh
bun install
bun run test
bun run check
bun run lab frontier --changed grid.query
```

Run the website:

```sh
cd web
bun install
bun run dev
```

[AGENTS.md](AGENTS.md) describes the layout and every check.
