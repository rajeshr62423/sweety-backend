const { pool } = require("../config/database");

const READING_SELECT_COLUMNS = `
  id,
  user_id,
  reading_date AS date,
  slot,
  value,
  created_at,
  updated_at
`;

/**
 * Acquires a transaction-scoped advisory lock keyed by (userId, readingDate).
 * Prevents concurrent inserts/updates from bypassing the 4-readings-per-day limit.
 * Automatically released when the enclosing transaction commits or rolls back.
 */
const acquireDailyLock = async (client, userId, readingDate) => {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
    [String(userId), String(readingDate)]
  );
};

const countReadingsForDate = async (client, userId, readingDate, excludeId = null) => {
  const params = [userId, readingDate];
  let sql = `
    SELECT COUNT(*)::int AS count
    FROM readings
    WHERE user_id = $1
      AND reading_date = $2
  `;

  if (excludeId) {
    params.push(excludeId);
    sql += " AND id <> $3";
  }

  const result = await client.query(sql, params);
  return result.rows[0].count;
};

const findByDateAndSlot = async (client, userId, readingDate, slot, excludeId = null) => {
  const params = [userId, readingDate, slot];
  let sql = `
    SELECT id
    FROM readings
    WHERE user_id = $1
      AND reading_date = $2
      AND slot = $3
  `;

  if (excludeId) {
    params.push(excludeId);
    sql += " AND id <> $4";
  }

  sql += " LIMIT 1";

  const result = await client.query(sql, params);
  return result.rows[0] || null;
};

const createReading = async (client, { userId, date, slot, value }) => {
  const query = `
    INSERT INTO readings (user_id, reading_date, slot, value)
    VALUES ($1, $2, $3, $4)
    RETURNING ${READING_SELECT_COLUMNS}
  `;

  const result = await client.query(query, [userId, date, slot, value]);
  return result.rows[0];
};

const SLOT_ORDER_SQL = `CASE slot
  WHEN 'MORNING' THEN 1
  WHEN 'AFTER_BREAKFAST' THEN 2
  WHEN 'AFTER_LUNCH' THEN 3
  WHEN 'AFTER_DINNER' THEN 4
  ELSE 5
END`;

const SLOT_LABEL_SQL = `CASE slot
  WHEN 'MORNING' THEN 'Morning (fasting)'
  WHEN 'AFTER_BREAKFAST' THEN 'After breakfast'
  WHEN 'AFTER_LUNCH' THEN 'After lunch'
  WHEN 'AFTER_DINNER' THEN 'After dinner'
  ELSE slot
END`;

// Strict allowlist mapping API sort keys to safe SQL expressions.
// Never interpolate user-supplied sort strings directly into SQL.
const READING_SORT_MAP = Object.freeze({
  date: "reading_date",
  reading_date: "reading_date",
  slot: SLOT_ORDER_SQL,
  value: "value",
  created_at: "created_at",
  updated_at: "updated_at",
});

const READING_SORT_FIELDS = Object.freeze(Object.keys(READING_SORT_MAP));

function resolveOrderByClause(sortField, sortOrder, defaultField = "date") {
  const safeSortExpr =
    READING_SORT_MAP[sortField] || READING_SORT_MAP[defaultField];
  const safeOrder = sortOrder === "ASC" ? "ASC" : "DESC";

  // Keep deterministic secondary tie-breakers for stable pagination across pages.
  if (sortField === "date" || sortField === "reading_date" || !sortField) {
    return `${safeSortExpr} ${safeOrder}, ${SLOT_ORDER_SQL} ASC, created_at DESC, id DESC`;
  }

  return `${safeSortExpr} ${safeOrder}, reading_date DESC, ${SLOT_ORDER_SQL} ASC, id DESC`;
}

function buildSearchCondition(searchPattern, paramIndex) {
  return {
    sql: `(
      slot ILIKE $${paramIndex} ESCAPE '\\'
      OR ${SLOT_LABEL_SQL} ILIKE $${paramIndex} ESCAPE '\\'
      OR value::text ILIKE $${paramIndex} ESCAPE '\\'
      OR TO_CHAR(reading_date, 'YYYY-MM-DD') ILIKE $${paramIndex} ESCAPE '\\'
    )`,
    param: searchPattern,
  };
}

const findReadingsByUser = async (userId, filters) => {
  const conditions = ["user_id = $1"];
  const params = [userId];
  let paramIndex = 2;

  if (filters.date) {
    conditions.push(`reading_date = $${paramIndex++}`);
    params.push(filters.date);
  } else {
    if (filters.startDate) {
      conditions.push(`reading_date >= $${paramIndex++}`);
      params.push(filters.startDate);
    }
    if (filters.endDate) {
      conditions.push(`reading_date <= $${paramIndex++}`);
      params.push(filters.endDate);
    }
  }

  if (filters.slot) {
    conditions.push(`slot = $${paramIndex++}`);
    params.push(filters.slot);
  }

  if (filters.searchPattern) {
    const searchCond = buildSearchCondition(filters.searchPattern, paramIndex++);
    conditions.push(searchCond.sql);
    params.push(searchCond.param);
  }

  const whereClause = conditions.join(" AND ");
  const orderByClause = resolveOrderByClause(filters.sort, filters.order);

  const countQuery = `
    SELECT COUNT(*)::int AS total
    FROM readings
    WHERE ${whereClause}
  `;

  const limitParam = paramIndex++;
  const offsetParam = paramIndex++;

  const dataQuery = `
    SELECT ${READING_SELECT_COLUMNS}
    FROM readings
    WHERE ${whereClause}
    ORDER BY ${orderByClause}
    LIMIT $${limitParam} OFFSET $${offsetParam}
  `;

  const [countResult, dataResult] = await Promise.all([
    pool.query(countQuery, params),
    pool.query(dataQuery, [...params, filters.limit, filters.offset]),
  ]);

  return {
    rows: dataResult.rows,
    total: countResult.rows[0].total,
  };
};

const findById = async (id, client = pool) => {
  const query = `
    SELECT ${READING_SELECT_COLUMNS}
    FROM readings
    WHERE id = $1
    LIMIT 1
  `;

  const result = await client.query(query, [id]);
  return result.rows[0] || null;
};

const findByIdForUser = async (id, userId, client = pool, options = {}) => {
  const lockClause = options.forUpdate ? " FOR UPDATE" : "";
  const query = `
    SELECT ${READING_SELECT_COLUMNS}
    FROM readings
    WHERE id = $1 AND user_id = $2
    LIMIT 1${lockClause}
  `;

  const result = await client.query(query, [id, userId]);
  return result.rows[0] || null;
};

const findOwnerById = async (id) => {
  const query = `
    SELECT id, user_id
    FROM readings
    WHERE id = $1
    LIMIT 1
  `;

  const result = await pool.query(query, [id]);
  return result.rows[0] || null;
};

const updateReading = async (client, { id, userId, date, slot, value }) => {
  const query = `
    UPDATE readings
    SET
      reading_date = $1,
      slot = $2,
      value = $3
    WHERE id = $4 AND user_id = $5
    RETURNING ${READING_SELECT_COLUMNS}
  `;

  const result = await client.query(query, [date, slot, value, id, userId]);
  return result.rows[0] || null;
};

const deleteReading = async (id, userId) => {
  const query = `
    DELETE FROM readings
    WHERE id = $1 AND user_id = $2
    RETURNING id
  `;

  const result = await pool.query(query, [id, userId]);
  return result.rows[0] || null;
};

module.exports = {
  READING_SORT_FIELDS,
  SLOT_ORDER_SQL,
  resolveOrderByClause,
  buildSearchCondition,
  acquireDailyLock,
  countReadingsForDate,
  findByDateAndSlot,
  createReading,
  findReadingsByUser,
  findById,
  findByIdForUser,
  findOwnerById,
  updateReading,
  deleteReading,
};
