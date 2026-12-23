/**
 * End-to-end tests (`npm run test:e2e`): the production build (`npm run build` first) served by
 * `next start` and driven in a real Chromium.
 *
 * The browser is Playwright's own Chromium (`npx playwright install chromium`). To use another
 * one, set PW_CHANNEL (e.g. `chrome`) or PW_EXECUTABLE_PATH (the path to a Chromium binary).
 */
import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "e2e",
  timeout: process.env.CI ? 240_000 : 90_000,
  expect: { timeout: process.env.CI ? 60_000 : 15_000 },
  fullyParallel: true,
  // Each one draws a whole city.
  workers: process.env.CI ? 1 : 3,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.PW_CHANNEL,
    // The scene needs WebGL: with the graphics card here, drawn by the processor in the CI.
    launchOptions: {
      executablePath: process.env.PW_EXECUTABLE_PATH,
      args: process.env.CI
        ? ["--enable-unsafe-swiftshader"]
        : ["--ignore-gpu-blocklist", "--enable-gpu", "--use-angle=vulkan", "--enable-features=Vulkan"],
    },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx next start --port ${PORT} --hostname 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    // As a guest, whatever .env.local says: the tests never touch a real database.
    env: { MONGODB_URI: "" },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
