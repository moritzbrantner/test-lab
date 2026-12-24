"use client";

import { ChartBars } from "@moritzbrantner/charts/plain";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@moritzbrantner/ui/components/stable/table";
import { PageContent, PageDescription, PageHeader, PageTitle } from "@moritzbrantner/ui/shell";
import { Suspense } from "react";

import { type Query, useQuery } from "../lib/query";
import {
  campaigns,
  changeLabels,
  defectLabels,
  reasons,
  shares,
  stages,
  summarize,
} from "../lib/selection";
import { Choices } from "./choices";

const source = "https://github.com/moritzbrantner/test-lab/blob/main/src/validation/select.ts";
const number = new Intl.NumberFormat("en");

type Props = { query?: URLSearchParams; show(query: Query, mode: "push"): void };

export function Selection() {
  return (
    <Suspense fallback={<SelectionView show={() => {}} />}>
      <LinkedSelection />
    </Suspense>
  );
}

function LinkedSelection() {
  const [query, setQuery] = useQuery();
  return <SelectionView query={query} show={setQuery} />;
}

/** `?bug=` picks the planted bug and `?change=` what the selector is told. */
function SelectionView({ query, show }: Props) {
  const campaign = campaigns.find(({ defect }) => defect === query?.get("bug")) ?? campaigns[0]!;
  const run =
    campaign.runs.find(({ declared }) => declared === query?.get("change")) ?? campaign.runs[0]!;
  const bugParam = campaign === campaigns[0] ? undefined : campaign.defect;
  const changeParam = run === campaign.runs[0] ? undefined : run.declared;
  const rows = run.decisions
    .map((decision, index) => ({
      ...decision,
      cost: campaign.tests[index]!.cost,
      found: run.detections.find((entry) => entry.id === decision.id)?.stage,
    }))
    .sort((a, b) => Number(b.status !== null) - Number(a.status !== null));
  const first = (id: string, all: string[]) => (id === all[0] ? undefined : id);

  return (
    <PageContent>
      <PageHeader>
        <div>
          <PageTitle>Run only the tests that matter</PageTitle>
          <PageDescription>
            Choose a bug, and what the selector is told about the change that caused it. The
            selector picks tests from that alone. Running all of them shows what it missed.
          </PageDescription>
        </div>
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid content-start gap-2">
          <h2 className="font-medium">Bug in the engine</h2>
          <Choices
            label="Bug"
            choices={campaigns.map(({ defect }) => ({ id: defect, label: defectLabels[defect]! }))}
            chosen={campaign.defect}
            onChoose={(id) =>
              show(
                {
                  bug: first(
                    id,
                    campaigns.map(({ defect }) => defect),
                  ),
                  change: changeParam,
                },
                "push",
              )
            }
          />
        </div>
        <div className="grid content-start gap-2">
          <h2 className="font-medium">What the selector is told has changed</h2>
          <Choices
            label="Change"
            choices={campaign.runs.map(({ declared }) => ({
              id: declared,
              label: changeLabels[declared]!,
            }))}
            chosen={run.declared}
            onChoose={(id) =>
              show(
                {
                  bug: bugParam,
                  change: first(
                    id,
                    campaign.runs.map(({ declared }) => declared),
                  ),
                },
                "push",
              )
            }
          />
        </div>
      </div>
      <p role="status" className="max-w-3xl">
        {summarize(run)}
      </p>
      <ChartBars
        ariaLabel="Chosen tests compared with all tests"
        bars={shares(run)}
        className="max-w-3xl"
        formatValue={(value) => `${value}%`}
        maximum={100}
      />
      <p className="max-w-3xl text-sm text-muted-foreground">
        The tests that run come first. “Failure found” is empty for a test that passes.
      </p>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Test</TableHead>
              <TableHead>Runs</TableHead>
              <TableHead className="hidden md:table-cell">Why</TableHead>
              <TableHead className="hidden md:table-cell">Failure found</TableHead>
              <TableHead className="text-right">Operations</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ id, kind, status, cost, found }) => (
              <TableRow key={id} data-runs={status !== null}>
                <TableCell className="whitespace-normal">
                  <span className="font-mono text-xs wrap-anywhere md:text-sm">{id}</span>
                  {/* A phone has no room for these two columns. */}
                  <span className="block text-sm text-muted-foreground md:hidden">
                    {reasons[kind]}
                    {found ? <span className="block">Failure found: {stages[found]}</span> : null}
                  </span>
                </TableCell>
                <TableCell>{status ? "Yes" : "No"}</TableCell>
                <TableCell className="hidden md:table-cell">{reasons[kind]}</TableCell>
                <TableCell className="hidden md:table-cell">{found ? stages[found] : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{number.format(cost)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="max-w-3xl text-sm text-muted-foreground">
        One broad test does most of the work, so running far fewer tests saves less than it seems.
        Operations are exact counts, not timings, and every change to the code must reproduce them.{" "}
        <a className="underline" href={source}>
          Read the selector
        </a>
      </p>
    </PageContent>
  );
}
