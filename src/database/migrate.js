const fs = require("fs");
const path = require("path");
const { pool, withTransaction, closePool } = require("../config/database");

const MIGRATIONS_DIR = path.join(__dirname, "migrations");

async function ensureMigrationsTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function runMigrations() {
  await ensureMigrationsTable();

  const { rows: appliedRows } = await pool.query(
    "SELECT filename FROM schema_migrations ORDER BY filename ASC"
  );
  const applied = new Set(appliedRows.map((row) => row.filename));

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  const executed = [];

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");

    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (filename) VALUES ($1)",
        [file]
      );
    });

    executed.push(file);
  }

  return executed;
}

if (require.main === module) {
  runMigrations()
    .then((executed) => {
      if (executed.length === 0) {
        console.log("Database is up to date. No pending migrations.");
      } else {
        console.log(`Applied migrations: ${executed.join(", ")}`);
      }
    })
    .catch((err) => {
      console.error("Migration failed:", err.message);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}

module.exports = { runMigrations };
