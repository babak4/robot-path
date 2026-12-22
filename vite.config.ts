import { defineConfig } from "vitest/config";
import preact from "@preact/preset-vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { licences } from "./tools/licences/plugin.ts";

export default defineConfig({
  plugins: [preact(), licences(), viteSingleFile()],
  build: {
    target: "es2022",
    // One inlined file has nothing to preload, and the helper is code we would have to credit.
    modulePreload: { polyfill: false },
  },
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "tools/**/*.test.ts"],
    environment: "node",
  },
});
