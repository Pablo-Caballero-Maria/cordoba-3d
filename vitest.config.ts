// Unit and component tests (`npm test`): jsdom stands in for the browser.
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    restoreMocks: true,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      // The engine draws with WebGL and the workers paint on OffscreenCanvas: e2e/ covers them in a real browser.
      exclude: [
        "src/engine/**",
        "src/worker/**",
        "src/sw/worker.ts",
        "src/lib/world/paint.ts",
        "src/lib/world/stuff.ts",
        "src/hooks/useEngine.ts",
      ],
      reporter: ["text-summary", "json-summary", "lcov", "html"],
    },
  },
});
