import type { Metadata } from "next";

import { FindBug } from "../components/find-bug";

export const metadata: Metadata = {
  description: "Random commands find a planted bug, and shrinking leaves the few that matter.",
};

export default function Page() {
  return <FindBug />;
}
