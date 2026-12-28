import { defineConfig, devices } from "@playwright/test";
import { APP_PORT, BACKEND_URL } from "./e2e/config";

const env = {
  NEXT_PUBLIC_SUPABASE_URL: BACKEND_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-browser-tests-only",
  // Gemini and the podcast directories are played by e2e/fake-web.mjs.
  YOUTUBE_API_KEY: "test",
  GEMINI_API_KEY: "local-browser-tests-only",
  NODE_OPTIONS: "--import=./e2e/fake-web.mjs",
};

export default defineConfig({
  testDir: "e2e",
  // All tests share one database.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    actionTimeout: 10_000,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "iphone",
      // iPhone size and touch, in Chromium. This is not a Safari test.
      use: { ...devices["iPhone 15"], browserName: "chromium" },
    },
  ],
  webServer: [
    { command: "node e2e/backend.ts", url: `${BACKEND_URL}/health` },
    {
      command: `npx next build && npx next start -p ${APP_PORT}`,
      url: `http://127.0.0.1:${APP_PORT}/login`,
      env,
      timeout: 180_000,
    },
  ],
});
