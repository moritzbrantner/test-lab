import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: "/test-lab",
  // Used from source, which needs no build when it is installed.
  transpilePackages: ["@moritzbrantner/charts"],
  images: { unoptimized: true },
  // The engine, the oracle and the results live outside this folder.
  turbopack: { root: path.join(import.meta.dirname, "..") },
};

export default nextConfig;
