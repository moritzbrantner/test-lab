import { buttonVariants } from "@moritzbrantner/ui/server";
import { PageContent, PageDescription, PageHeader, PageTitle } from "@moritzbrantner/ui/shell";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <PageContent>
      <PageHeader>
        <div>
          <PageTitle>This page does not exist</PageTitle>
          <PageDescription>Test Lab has two pages. Open one of them instead.</PageDescription>
        </div>
      </PageHeader>
      <div className="flex flex-wrap gap-2">
        <Link href="/" className={buttonVariants()}>
          Find a bug
        </Link>
        <Link href="/selection/" className={buttonVariants({ variant: "outline" })}>
          Choose tests
        </Link>
      </div>
    </PageContent>
  );
}
