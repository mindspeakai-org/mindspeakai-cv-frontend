import { defineConfig, devices } from "@playwright/test";

// Browser tests of the dashboard with a fake camera and a fake backend, so they need neither.
// The first time: pnpm exec playwright install chromium
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/setup.ts",
  fullyParallel: true,
  // Each test runs a browser encoding camera frames: more at once starves a busy computer.
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://localhost:3100",
    // The full browser: the smaller headless one has no camera support at all.
    channel: "chromium",
    launchOptions: { args: ["--use-fake-device-for-media-stream"] },
  },
  // The built app, as people get it. A development server compiles pages while tests use them.
  webServer: {
    command: "pnpm build && pnpm exec next start --port 3100",
    url: "http://localhost:3100",
    reuseExistingServer: true,
    timeout: 600_000,
  },
});
