import { execSync } from "node:child_process";
import { rmSync } from "node:fs";

// Migrate a fresh throwaway SQLite DB BEFORE the dev server serves any request.
// Runs as part of the Playwright `webServer` command (not globalSetup) so it is
// guaranteed to finish before the server boots — otherwise the readiness poll
// (or first request) hits a DB-backed route and the app caches a connection to
// an unmigrated DB, surfacing "no such table". TURSO_DATABASE_URL is provided by
// the webServer `env` (a file DB), so drizzle-kit targets it, not prod.
rmSync(".e2e.db", { force: true });
execSync("npx drizzle-kit migrate", { stdio: "inherit" });
// Seed the production profile (platform admin + demo shop owner + example shop)
// so authenticated E2E journeys can log in against deterministic data.
execSync("npx tsx scripts/seed.ts production", { stdio: "inherit" });
// Seed deterministic credit-tab / staff fixtures for the QR collection E2E spec.
execSync(
  "node --import ./scripts/register-test-hooks.mjs --import tsx tests/e2e/seed-qr-fixture.ts",
  {
    stdio: "inherit",
    env: {
      ...process.env,
      TSX_TSCONFIG_PATH: "tsconfig.test.json",
    },
  },
);
