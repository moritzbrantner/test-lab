import type { Metadata } from "next";

import { FindBug } from "../components/find-bug";

export const metadata: Metadata = {
  // The home page does not get the title template of the layout beside it.
  title: { absolute: "Find a bug · Test Lab" },
  description: "Random commands find a planted bug, and shrinking leaves the few that matter.",
};

export default function Page() {
  return <FindBug />;
}
