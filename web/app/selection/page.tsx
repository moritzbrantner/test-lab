import type { Metadata } from "next";

import { Selection } from "../../components/selection";

export const metadata: Metadata = {
  title: "Choose tests",
  description: "Which tests are worth running for a change, and what running fewer can miss.",
};

export default function Page() {
  return <Selection />;
}
