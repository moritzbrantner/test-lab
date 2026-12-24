"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Slider } from "@moritzbrantner/ui/components/stable/slider";
import {
  PageContent,
  PageDescription,
  PageHeader,
  PageTitle,
  SectionGrid,
  Surface,
  SurfaceContent,
  SurfaceDescription,
  SurfaceHeader,
  SurfaceTitle,
} from "@moritzbrantner/ui/shell";
import { Suspense, useMemo } from "react";

import type { Command, Snapshot } from "../../src/world/model.ts";
import {
  config,
  correctStates,
  describeCommand,
  describeViolation,
  engines,
  findBug,
  historyLength,
  readNumber,
} from "../lib/engines";
import { type Query, useQuery } from "../lib/query";
import { Choices } from "./choices";

type Show = (query: Query, mode: "push" | "replace") => void;

export function FindBug() {
  return (
    <Suspense fallback={<BugView show={() => {}} />}>
      <LinkedBug />
    </Suspense>
  );
}

function LinkedBug() {
  const [query, setQuery] = useQuery();
  return <BugView query={query} show={setQuery} />;
}

/** `?engine=` picks the engine, `?history=` the random commands, `?step=` the command in view. */
function BugView({ query, show }: { query?: URLSearchParams; show: Show }) {
  const engine = engines.find(({ id }) => id === query?.get("engine")) ?? engines[0]!;
  const history = readNumber(query?.get("history"), 9999, 1);
  const found = useMemo(() => findBug(engine, history), [engine, history]);
  const engineParam = engine === engines[0] ? undefined : engine.id;
  const historyParam = history === 1 ? undefined : String(history);

  return (
    <PageContent>
      <PageHeader>
        <div>
          <PageTitle>Find a bug with random commands</PageTitle>
          <PageDescription>
            Points move on a grid, and a fast engine says which ones are close together. Each of its
            answers is compared with a slow, simple engine. When they differ, commands are left out
            until only the ones that matter remain.
          </PageDescription>
        </div>
      </PageHeader>
      <div className="grid gap-2">
        <h2 className="font-medium">Engine to test</h2>
        <Choices
          label="Engine"
          choices={engines}
          chosen={engine.id}
          onChoose={(id) =>
            show({ engine: id === engines[0]!.id ? undefined : id, history: historyParam }, "push")
          }
        />
      </div>
      <p>{engine.description}</p>
      <div className="flex flex-wrap items-center gap-4">
        <Button
          variant="outline"
          onClick={() =>
            show({ engine: engineParam, history: String((history % 9999) + 1) }, "push")
          }
        >
          Try other random commands
        </Button>
        <p role="status">
          {found
            ? `Command ${found.foundAt} of ${historyLength} goes wrong. ${found.commands.length} commands are enough to show it.`
            : `All ${historyLength} commands get the right answer.`}
        </p>
      </div>
      {found ? (
        <Example
          commands={found.commands}
          wrong={found.violations.map(describeViolation)}
          step={readNumber(query?.get("step"), found.commands.length, found.commands.length)}
          onStep={(step) =>
            show(
              {
                engine: engineParam,
                history: historyParam,
                step: step === found.commands.length ? undefined : String(step),
              },
              "replace",
            )
          }
        />
      ) : (
        <p className="max-w-3xl text-muted-foreground">
          There are no commands to show, because nothing went wrong. Choose an engine with a bug to
          see the commands that expose it.
        </p>
      )}
    </PageContent>
  );
}

function Example(props: {
  commands: Command[];
  wrong: string[];
  step: number;
  onStep(step: number): void;
}) {
  const { commands, wrong, step, onStep } = props;
  const states = useMemo(() => correctStates(commands), [commands]);
  const last = commands.length;
  return (
    <SectionGrid columns="two">
      <Surface aria-label="Commands" className="grid content-start gap-4">
        <SurfaceHeader>
          <SurfaceTitle>The commands that matter</SurfaceTitle>
          <SurfaceDescription>
            Leaving out any one of them hides the bug. Choose a command to see the grid after it.
            Positions run from 0 to {config.size - 1}.
          </SurfaceDescription>
        </SurfaceHeader>
        <SurfaceContent className="grid gap-4">
          <div className="grid gap-3">
            <span id="step-label" className="text-sm font-medium tabular-nums">
              Command {step} of {last}
            </span>
            <Slider
              aria-labelledby="step-label"
              min={1}
              max={last}
              step={1}
              value={[step]}
              onValueChange={([value = last]) => onStep(value)}
            />
          </div>
          <ol className="grid gap-1">
            {commands.map((command, index) => (
              <li
                key={index}
                aria-current={index + 1 === step ? "step" : undefined}
                className="rounded-md tabular-nums aria-[current=step]:bg-primary/20"
              >
                <Button
                  variant="ghost"
                  className="h-auto min-h-10 w-full flex-col items-start gap-0 px-3 py-2 text-left text-base font-normal whitespace-normal"
                  onClick={() => onStep(index + 1)}
                >
                  <span>{describeCommand(command)}</span>
                  {index + 1 === last
                    ? wrong.map((text) => (
                        <span key={text} className="font-medium text-destructive">
                          {text}
                        </span>
                      ))
                    : null}
                </Button>
              </li>
            ))}
          </ol>
        </SurfaceContent>
      </Surface>
      <Surface aria-label="Correct world" className="grid content-start gap-4">
        <SurfaceHeader>
          <SurfaceTitle>Where everything really is</SurfaceTitle>
          <SurfaceDescription>
            The lines are the cells the fast engine uses. Rings mark points that touch, which means
            at most {config.contactRadius} apart.
            {commands[step - 1]!.op === "query-neighbors"
              ? " The dashed circle is the area to search."
              : null}
          </SurfaceDescription>
        </SurfaceHeader>
        <SurfaceContent>
          <WorldMap state={states[step - 1]!} command={commands[step - 1]!} />
        </SurfaceContent>
      </Surface>
    </SectionGrid>
  );
}

const cell = 8;

function WorldMap({ state, command }: { state: Snapshot; command: Command }) {
  const { size, contactRadius } = config;
  const lines = Array.from({ length: size / cell + 1 }, (_, index) => index * cell);
  const center =
    command.op === "query-neighbors" && state.entities.find(({ id }) => id === command.id);
  const names = state.entities.map(({ id, x, y }) => `#${id} at ${x}, ${y}`).join("; ");
  return (
    <svg
      role="img"
      aria-label={names ? `World with ${names}` : "Empty world"}
      viewBox={`-1 -4 ${size + 2} ${size + 8}`}
      className="mx-auto w-full max-w-lg"
    >
      {lines.map((at) => (
        <path
          key={at}
          d={`M${at} 0V${size}M0 ${at}H${size}`}
          className="stroke-border"
          strokeWidth={0.15}
        />
      ))}
      {center ? (
        <circle
          cx={center.x + 0.5}
          cy={center.y + 0.5}
          r={(command as { radius: number }).radius}
          fill="none"
          className="stroke-foreground"
          strokeWidth={0.25}
          strokeDasharray="1 0.8"
        />
      ) : null}
      {state.entities.map(({ id, x, y }) => {
        const near = state.entities.some(
          (other) =>
            other.id !== id && (other.x - x) ** 2 + (other.y - y) ** 2 <= contactRadius ** 2,
        );
        // Of two points side by side, the lower one gets its name below, so both can be read.
        const below = state.entities.some(
          (other) =>
            Math.abs(other.x - x) < 10 &&
            Math.abs(other.y - y) < 6 &&
            (other.y < y || (other.y === y && other.id < id)),
        );
        return (
          <g key={id}>
            {near ? (
              <circle
                cx={x + 0.5}
                cy={y + 0.5}
                r={contactRadius}
                fill="none"
                className="stroke-foreground"
                strokeWidth={0.2}
              />
            ) : null}
            <circle cx={x + 0.5} cy={y + 0.5} r={0.9} fill="var(--series-1)" />
            <text
              x={x + (x > size - 8 ? -1 : 2)}
              y={y + (below ? 3.6 : -0.5)}
              textAnchor={x > size - 8 ? "end" : "start"}
              className="fill-foreground"
              fontSize={2.6}
            >
              #{id}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
