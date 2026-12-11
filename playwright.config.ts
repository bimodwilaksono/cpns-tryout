import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
const HOST = "127.0.0.1";
const BASE_URL = `http://${HOST}:${PORT}`;
const TEST_DATABASE_URL =
  "postgresql://tryout_cpns:tryout_cpns_test_password@localhost:5433/tryout_cpns_test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx tsx scripts/bootstrap-db.ts && npm run start",
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      PORT: String(PORT),
      HOST,
      NODE_ENV: "test",
      ALLOW_DEV_LOGIN: "true",
      BETTER_AUTH_URL: BASE_URL,
      DATABASE_URL: TEST_DATABASE_URL,
      PRIVATE_ASSETS_DIR: "./content/packages/skd-2026-p1/assets",
    },
  },
});
