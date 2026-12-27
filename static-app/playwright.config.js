// Playwright for the static build. `npm test` walks every phase-1 flow end to end and runs the parity check against the Python app's references;
// `npm run test:visual` compares screenshots of each screen in both themes (baselines are kept per platform; a missing one is written on first run).
// Scryfall is stood in for by tests/scryfall-mock.js, so the tests need no network. PF_CHROMIUM may point at a Chromium to use instead of Playwright's own.
import { defineConfig, devices } from "@playwright/test";

const exe = process.env.PF_CHROMIUM;
const launchOptions = exe ? { executablePath: exe, args: ["--no-sandbox", "--disable-gpu", "--no-zygote"] } : {};
const PORT = Number(process.env.PF_PORT || 7871);

export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  expect: { timeout: 15_000, toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled", caret: "hide" } },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  updateSnapshots: "missing",
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}-{platform}{ext}",
  use: { baseURL: `http://127.0.0.1:${PORT}`, acceptDownloads: true, launchOptions, colorScheme: "dark", locale: "en-US", timezoneId: "America/Chicago" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 }, launchOptions }, testIgnore: /visual\.spec/ },
    { name: "visual", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 }, launchOptions }, testMatch: /visual\.spec/ },
  ],
  webServer: { command: `node serve.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/index.html`, reuseExistingServer: true, timeout: 20_000 },
});
