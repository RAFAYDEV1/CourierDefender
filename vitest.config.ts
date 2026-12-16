import { defineConfig } from "vitest/config";

// Standalone config: tests hit Postgres only, so skip the app's Vite plugins.
export default defineConfig({ test: { include: ["tests/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 120_000 } });
