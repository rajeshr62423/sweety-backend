const { pool, closePool } = require("../../src/config/database");
const { runMigrations } = require("../../src/database/migrate");

async function canConnectToTestDb() {
  // Safety guard: never run destructive TRUNCATE tests against the primary
  // DATABASE_URL unless TEST_DATABASE_URL is explicitly configured and distinct
  // (or points to a local localhost/127.0.0.1 database).
  const testUrl = process.env.TEST_DATABASE_URL || "";
  const primaryUrl = process.env.DATABASE_URL || "";
  const isLocalTestUrl =
    /localhost|127\.0\.0\.1/i.test(testUrl);
  const isDistinctFromPrimary =
    Boolean(testUrl) && testUrl !== primaryUrl;

  if (!isLocalTestUrl && !isDistinctFromPrimary) {
    return false;
  }

  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}

async function setupTestDatabase() {
  await runMigrations();
}

async function resetTestDatabase() {
  await pool.query("TRUNCATE TABLE readings, users RESTART IDENTITY CASCADE");
}

module.exports = {
  pool,
  closePool,
  canConnectToTestDb,
  setupTestDatabase,
  resetTestDatabase,
};
