import { defineConfig, devices } from "@playwright/test";

const unified = process.env.ROAMLY_E2E_CONTROL === "1";
const port = unified ? 14371 : 4173;
export default defineConfig({
  testIgnore: unified ? undefined : "**/control.spec.ts",
  testMatch: unified ? "**/control.spec.ts" : "**/*.spec.ts",
  testDir: "./e2e",
  outputDir: unified ? "test-results/control" : "test-results/local",
  fullyParallel: true,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:" + port,
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : undefined,
    trace: "retain-on-failure",
  },
  webServer: {
    command:
      "pnpm preview --host 127.0.0.1 --port " +
      port +
      (unified ? " --outDir dist-control" : ""),
    port,
    reuseExistingServer: !process.env.ROAMLY_E2E_CONTROL,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
