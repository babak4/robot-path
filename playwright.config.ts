import { defineConfig, devices } from "@playwright/test";

// The browser tests open the built page straight from disk, as a player would.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    viewport: { width: 1280, height: 720 },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 720 } },
    },
    // Chromium runs everything. The others play every step, and use each editor once.
    ...(["firefox", "webkit"] as const).map((name) => ({
      name,
      use: {
        ...devices[name === "firefox" ? "Desktop Firefox" : "Desktop Safari"],
        viewport: { width: 1280, height: 720 },
        // On a Mac, Firefox stops only at text boxes unless it is told otherwise.
        ...(name === "firefox"
          ? { launchOptions: { firefoxUserPrefs: { "accessibility.tabfocus": 7 } } }
          : {}),
      },
      testMatch: ["every-step.spec.ts", "editors.spec.ts"],
    })),
  ],
});
