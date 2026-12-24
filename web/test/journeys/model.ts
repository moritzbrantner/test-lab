import { type SnapshotFrom, setup } from "xstate";

/**
 * What a visitor can do and what they must then see, written by hand. It imports
 * nothing from the site, so a wrong page cannot make its own expectation wrong.
 */

type Shown = {
  heading: string;
  /** The buttons that show as chosen, in page order. */
  pressed: string[];
  /** The result in words. */
  says: string;
  /** The command in view, when the page has found a bug. */
  command?: string;
};

const find = "Find a bug with random commands";
const choose = "Run only the tests that matter";
const wrong = (engine: string, at: number, enough: number, command: string): Shown => ({
  heading: find,
  pressed: [engine],
  says: `Command ${at} of 400 goes wrong. ${enough} commands are enough to show it.`,
  command,
});
const right: Shown = {
  heading: find,
  pressed: ["Correct engine"],
  says: "All 400 commands get the right answer.",
};
const cells = "Misses the next cell";
const moves = "Forgets a move";
const selection = (bug: string, change: string, says: string): Shown => ({
  heading: choose,
  pressed: [bug, change],
  says,
});
const lost = "The bug gets through, because the change was described wrongly.";

/** Every address in the site, for the first two random histories. */
export const addresses: Record<string, Shown> = {
  "/": wrong(cells, 92, 5, "Everything moves once"),
  "/?step=1": wrong(cells, 92, 5, "Add #7 at 24, 32, moving by 1, 0"),
  "/?history=2": wrong(cells, 68, 3, "Who is within distance 12 of #12?"),
  "/?history=2&step=1": wrong(cells, 68, 3, "Add #32 at 54, 35, moving by -2, -1"),
  "/?engine=stale-move": wrong(moves, 67, 3, "Everything moves once"),
  "/?engine=stale-move&step=1": wrong(moves, 67, 3, "Add #37 at 11, 56, moving by 1, 1"),
  "/?engine=stale-move&history=2": wrong(moves, 32, 3, "Everything moves once"),
  "/?engine=stale-move&history=2&step=1": wrong(moves, 32, 3, "Add #47 at 62, 12, moving by 1, -3"),
  "/?engine=correct": right,
  "/?engine=correct&history=2": right,
  "/selection/": selection(
    cells,
    "Searching the cells",
    "It runs 7 of 30 tests and does 49% of the work, 22,052 of 45,240 engine operations. The bug is found by 4 of them.",
  ),
  "/selection/?change=grid.index": selection(
    cells,
    "Filing into cells",
    "It runs 5 of 30 tests and does 49% of the work, 22,041 of 45,240 engine operations. The bug is found by 2 of them.",
  ),
  "/selection/?change=ROADMAP.md": selection(
    cells,
    "Only a document",
    `It runs 3 of 30 tests and does 0% of the work, 0 of 45,240 engine operations. ${lost} 10 skipped tests would have failed.`,
  ),
  "/selection/?bug=stale-move": selection(
    moves,
    "Searching the cells",
    "It runs 7 of 30 tests and does 44% of the work, 13,881 of 31,431 engine operations. The bug is found by 2 of them.",
  ),
  "/selection/?bug=stale-move&change=grid.index": selection(
    moves,
    "Filing into cells",
    "It runs 5 of 30 tests and does 44% of the work, 13,870 of 31,431 engine operations. The bug is found by 2 of them.",
  ),
  "/selection/?bug=stale-move&change=ROADMAP.md": selection(
    moves,
    "Only a document",
    `It runs 3 of 30 tests and does 0% of the work, 0 of 31,431 engine operations. ${lost} 6 skipped tests would have failed.`,
  ),
  "/selection/?bug=none": selection(
    "No bug",
    "Searching the cells",
    "It runs 7 of 30 tests and does 36% of the work, 22,052 of 62,117 engine operations. No test fails, chosen or not.",
  ),
  "/selection/?bug=none&change=grid.index": selection(
    "No bug",
    "Filing into cells",
    "It runs 5 of 30 tests and does 35% of the work, 22,041 of 62,117 engine operations. No test fails, chosen or not.",
  ),
  "/selection/?bug=none&change=ROADMAP.md": selection(
    "No bug",
    "Only a document",
    "It runs 3 of 30 tests and does 0% of the work, 0 of 62,117 engine operations. No test fails, chosen or not.",
  ),
};

export type Event =
  | { type: "OPEN"; link: string; to: string }
  | { type: "PICK"; group: "Engine" | "Bug" | "Change"; button: string; value: string }
  | {
      type:
        | "OTHER COMMANDS"
        | "FIRST STEP"
        | "LAST STEP"
        | "FIRST COMMAND"
        | "LAST COMMAND"
        | "BACK"
        | "FORWARD"
        | "RELOAD";
    };

export const events: Event[] = [
  { type: "OPEN", link: "Find a bug", to: "/" },
  { type: "OPEN", link: "Choose tests", to: "/selection/" },
  { type: "PICK", group: "Engine", button: cells, value: "" },
  { type: "PICK", group: "Engine", button: moves, value: "stale-move" },
  { type: "PICK", group: "Engine", button: "Correct engine", value: "correct" },
  { type: "PICK", group: "Bug", button: cells, value: "" },
  { type: "PICK", group: "Bug", button: moves, value: "stale-move" },
  { type: "PICK", group: "Bug", button: "No bug", value: "none" },
  { type: "PICK", group: "Change", button: "Searching the cells", value: "" },
  { type: "PICK", group: "Change", button: "Filing into cells", value: "grid.index" },
  { type: "PICK", group: "Change", button: "Only a document", value: "ROADMAP.md" },
  { type: "OTHER COMMANDS" },
  { type: "FIRST STEP" },
  { type: "LAST STEP" },
  { type: "FIRST COMMAND" },
  { type: "LAST COMMAND" },
  { type: "BACK" },
  { type: "FORWARD" },
  { type: "RELOAD" },
];

/** Longest history the model follows. Four let every page be followed by any other. */
const depth = 4;

type Context = { history: string[]; at: number };
const address = ({ history, at }: Context) => history[at]!;
const path = (to: string) => to.split("?")[0]!;

/** The address after one choice. The other choices stay, and the step starts over. */
function choice(from: string, name: string, value: string): string {
  const query = new URLSearchParams(from.split("?")[1]);
  const kept = ["engine", "history", "bug", "change"].map((key) => [
    key,
    key === name ? value : (query.get(key) ?? ""),
  ]);
  const search = new URLSearchParams(kept.filter(([, entry]) => entry)).toString();
  return path(from) + (search && `?${search}`);
}

function target(context: Context, event: Event): string {
  const from = address(context);
  if (event.type === "OPEN") return event.to;
  if (event.type === "PICK") return choice(from, event.group.toLowerCase(), event.value);
  return choice(from, "history", "2");
}

function visit(context: Context, event: Event): Context {
  const to = target(context, event);
  if (to === address(context)) return context;
  const history = [...context.history.slice(0, context.at + 1), to];
  return { history, at: history.length - 1 };
}

const replace = (context: Context, to: string): Context => ({
  ...context,
  history: context.history.with(context.at, to),
});

const site = setup({ types: { context: {} as Context, events: {} as Event } });
const move = (next: (context: Context, event: Event) => Context) =>
  site.assign(({ context, event }) => next(context, event));
const fits = (context: Context, event: Event) =>
  target(context, event) === address(context) || context.at + 1 < depth;
const isFind = (context: Context) => path(address(context)) === "/";

const toFirst = {
  guard: ({ context }: { context: Context }) =>
    !!addresses[address(context)]!.command && !address(context).includes("step="),
  actions: move((context) => {
    const from = address(context);
    return replace(context, `${from}${from.includes("?") ? "&" : "?"}step=1`);
  }),
};
const toLast = {
  guard: ({ context }: { context: Context }) => address(context).includes("step="),
  actions: move((context) => replace(context, address(context).replace(/[?&]step=1$/, ""))),
};

export const machine = site.createMachine({
  context: { history: ["/"], at: 0 },
  on: {
    OPEN: { guard: ({ context, event }) => fits(context, event), actions: move(visit) },
    PICK: {
      guard: ({ context, event }) =>
        isFind(context) === (event.group === "Engine") && fits(context, event),
      actions: move(visit),
    },
    // The page offers thousands of histories. The model knows two.
    "OTHER COMMANDS": {
      guard: ({ context, event }) =>
        isFind(context) && !address(context).includes("history=") && fits(context, event),
      actions: move(visit),
    },
    // The slider and the list of commands do the same.
    "FIRST STEP": toFirst,
    "FIRST COMMAND": toFirst,
    "LAST STEP": toLast,
    "LAST COMMAND": toLast,
    BACK: {
      guard: ({ context }) => context.at > 0,
      actions: move((context) => ({ ...context, at: context.at - 1 })),
    },
    FORWARD: {
      guard: ({ context }) => context.at + 1 < context.history.length,
      actions: move((context) => ({ ...context, at: context.at + 1 })),
    },
    // Everything a visitor sees is in the address, so a reload changes nothing.
    RELOAD: { actions: () => {} },
  },
});

export type State = SnapshotFrom<typeof machine>;
export const addressOf = (state: State) => address(state.context);
