import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: "/test-lab",
  images: { unoptimized: true },
  // The engine, the oracle and the results live outside this folder.
  turbopack: { root: path.join(import.meta.dirname, "..") },
};

export default nextConfig;
