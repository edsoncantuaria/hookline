import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@server": path.resolve(__dirname, "src/server"),
      "@shared": path.resolve(__dirname, "src/shared"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts", "src/server/**/*.test.ts"],
    environment: "node",
    globals: true,
    testTimeout: 20000,
    hookTimeout: 20000,
    pool: "forks",
  },
});
