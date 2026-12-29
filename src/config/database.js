const { Pool, types } = require("pg");
const { env } = require("./environment");

// Return PostgreSQL DATE (OID 1082) columns as exact "YYYY-MM-DD" strings
// to avoid implicit local-timezone shifting when serialized to JSON.
types.setTypeParser(1082, (value) => value);

const pool = new Pool({
  connectionString: env.ACTIVE_DATABASE_URL,
  max: env.DB_POOL_MAX,
  idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
  ssl: env.DB_SSL ? { rejectUnauthorized: true } : false,
});

pool.on("error", (err) => {
  console.error(
    JSON.stringify({
      level: "error",
      event: "db_pool_error",
      message: err.message,
      timestamp: new Date().toISOString(),
    })
  );
});

/**
 * Executes a callback inside a PostgreSQL transaction using a dedicated client.
 * Commits on success and rolls back automatically on any thrown error.
 */
const withTransaction = async (callback) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

const checkDatabaseHealth = async () => {
  await pool.query("SELECT 1");
  return true;
};

const closePool = async () => {
  await pool.end();
};

module.exports = {
  pool,
  withTransaction,
  checkDatabaseHealth,
  closePool,
};
