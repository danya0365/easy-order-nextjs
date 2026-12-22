// Aligns `__drizzle_migrations.created_at` with the timestamps in
// drizzle/meta/_journal.json.
//
// Why: drizzle's libsql migrator only looks at the single row with the largest
// created_at and then applies every journal entry whose `when` is greater than
// that value. If a production DB recorded a created_at from the future (clock
// skew, manual insert, a skipped journal timestamp), all newer migrations are
// silently skipped. This script matches rows to journal entries by hash and
// rewrites created_at to the journal timestamp.
//
// Usage (reads TURSO_DATABASE_URL / TURSO_AUTH_TOKEN from env or .env.local):
//   npm run db:align-migrations            # dry-run: show what would change
//   npm run db:align-migrations -- --apply # write the fixes
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";
import { createClient } from "@libsql/client";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const apply = process.argv.includes("--apply");
const url = process.env.TURSO_DATABASE_URL;
const authToken = process.env.TURSO_AUTH_TOKEN;

if (!url) {
  console.error("TURSO_DATABASE_URL is not set (env or .env.local).");
  process.exit(1);
}

const migrationsFolder = path.join(process.cwd(), "drizzle");
const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));

const expected = journal.entries.map((entry) => {
  const file = path.join(migrationsFolder, `${entry.tag}.sql`);
  const query = fs.readFileSync(file, "utf8");
  return {
    idx: entry.idx,
    tag: entry.tag,
    when: Number(entry.when),
    hash: crypto.createHash("sha256").update(query).digest("hex"),
  };
});
const expectedByHash = new Map(expected.map((m) => [m.hash, m]));

const client = createClient({ url, authToken });

async function main() {
  const table = await client.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'",
  );
  if (table.rows.length === 0) {
    console.log("__drizzle_migrations does not exist yet — no migrations applied; nothing to align.");
    return;
  }

  // NOTE: drizzle creates this table with `id SERIAL PRIMARY KEY`; in SQLite
  // that does not auto-assign an id, so rows can have id = NULL. Key by hash.
  const rows = await client.execute(
    "SELECT id, hash, created_at FROM __drizzle_migrations ORDER BY created_at ASC, id ASC",
  );

  const appliedHashes = new Set(rows.rows.map((r) => String(r.hash)));
  const updatesByHash = new Map();
  const unknown = [];

  for (const row of rows.rows) {
    const hash = String(row.hash);
    const current = Number(row.created_at);
    const match = expectedByHash.get(hash);
    if (!match) {
      unknown.push({ hash, current });
      continue;
    }
    if (current !== match.when) {
      const prev = updatesByHash.get(hash);
      if (!prev) {
        updatesByHash.set(hash, { hash, tag: match.tag, current, target: match.when });
      }
    }
  }
  const updates = [...updatesByHash.values()];

  const pending = expected.filter((m) => !appliedHashes.has(m.hash));

  console.log(`Migrations in journal: ${expected.length}`);
  console.log(`Rows in __drizzle_migrations: ${rows.rows.length}`);
  console.log(`Pending (not yet applied): ${pending.length}`);
  if (pending.length > 0) {
    const first = pending[0];
    const last = pending[pending.length - 1];
    console.log(`  first: ${first.idx} ${first.tag} (when=${first.when})`);
    console.log(`  last:  ${last.idx} ${last.tag} (when=${last.when})`);
  }

  if (updates.length === 0) {
    console.log("All applied rows already match journal timestamps.");
  } else {
    console.log(`\nTimestamp mismatches: ${updates.length}`);
    for (const u of updates) {
      console.log(
        `  ${u.tag} (${u.hash.slice(0, 12)}…): created_at ${u.current} -> ${u.target}` +
          (u.current > u.target ? " (future-dated: would block newer migrations)" : ""),
      );
    }
  }

  if (unknown.length > 0) {
    console.log(`\nUnknown hashes (not in journal): ${unknown.length}`);
    for (const u of unknown) {
      console.log(`  ${u.hash.slice(0, 12)}… created_at=${u.current}`);
    }
  }

  // Predict what drizzle will do after the planned updates: it compares each
  // pending migration's `when` against the largest created_at in the table.
  const alignedTimes = rows.rows.map((r) => {
    const hash = String(r.hash);
    const planned = updatesByHash.get(hash);
    return planned ? planned.target : Number(r.created_at);
  });
  const lastAppliedAt = alignedTimes.length > 0 ? Math.max(...alignedTimes) : 0;
  const wouldSkip = pending.filter((m) => m.when <= lastAppliedAt);
  if (wouldSkip.length > 0) {
    console.log(
      `\nWARNING: ${wouldSkip.length} pending migration(s) have when <= last applied created_at (${lastAppliedAt}) and would be skipped:`,
    );
    for (const m of wouldSkip) console.log(`  ${m.idx} ${m.tag} when=${m.when}`);
  } else if (pending.length > 0) {
    console.log(
      `\nAfter alignment, drizzle will apply ${pending.length} pending migration(s) (last applied created_at=${lastAppliedAt}).`,
    );
  }

  if (updates.length === 0) return;

  if (!apply) {
    console.log("\nDry-run only. Re-run with `-- --apply` to update created_at.");
    return;
  }

  await client.batch(
    updates.map((u) => ({
      sql: "UPDATE __drizzle_migrations SET created_at = ? WHERE hash = ?",
      args: [u.target, u.hash],
    })),
    "write",
  );
  console.log(`\nApplied ${updates.length} created_at update(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.close());
