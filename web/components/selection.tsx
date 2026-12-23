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
  const first = (id: string, all: string[]) => (id === all[0] ? undefined : id);

  return (
    <PageContent>
      <PageHeader>
        <div>
          <PageTitle>Run only the tests that matter</PageTitle>
          <PageDescription>
            A selector picks tests from a description of the change. Running all of them shows what
            it missed.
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
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Test</TableHead>
              <TableHead>Runs</TableHead>
              <TableHead>Why</TableHead>
              <TableHead>Failure found</TableHead>
              <TableHead className="text-right">Operations</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {run.decisions.map(({ id, kind, status }, index) => {
              const detection = run.detections.find((entry) => entry.id === id);
              return (
                <TableRow key={id} data-runs={status !== null}>
                  <TableCell className="font-mono text-sm">{id}</TableCell>
                  <TableCell>{status ? "Yes" : "No"}</TableCell>
                  <TableCell>{reasons[kind]}</TableCell>
                  <TableCell>{detection ? stages[detection.stage] : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number.format(campaign.tests[index]!.cost)}
                  </TableCell>
                </TableRow>
              );
            })}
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
