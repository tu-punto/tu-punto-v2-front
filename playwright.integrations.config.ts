import { defineConfig } from "@playwright/test";

// Run after npm run build. The production preview avoids recompiling the entire
// application during these isolated UI checks.
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "integrations.spec.ts",
  workers: 1,
  timeout: 60000,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:4174", headless: true, screenshot: "only-on-failure" },
  webServer: { command: "npm run preview -- --host 127.0.0.1 --port 4174 --strictPort", url: "http://127.0.0.1:4174", reuseExistingServer: false, timeout: 30000 },
});
