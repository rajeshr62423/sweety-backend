const { pool } = require("../config/database");
const {
  buildSearchCondition,
  resolveOrderByClause,
} = require("./reading.repository");

const getRangeStats = async (userId, startDate, endDate) => {
  const query = `
    SELECT
      MAX(value)::int AS highest,
      MIN(value)::int AS lowest,
      ROUND(AVG(value)::numeric, 1)::float8 AS average,
      COUNT(*)::int AS count
    FROM readings
    WHERE user_id = $1
      AND reading_date >= $2
      AND reading_date <= $3
  `;

  const result = await pool.query(query, [userId, startDate, endDate]);
  const row = result.rows[0];

  if (!row || row.count === 0) {
    return {
      highest: null,
      lowest: null,
      average: null,
      count: 0,
    };
  }

  return {
    highest: row.highest,
    lowest: row.lowest,
    average: row.average,
    count: row.count,
  };
};

const getDailyDetails = async (userId, date, options = {}) => {
  const conditions = ["user_id = $1", "reading_date = $2"];
  const params = [userId, date];
  let paramIndex = 3;

  if (options.searchPattern) {
    const searchCond = buildSearchCondition(options.searchPattern, paramIndex++);
    conditions.push(searchCond.sql);
    params.push(searchCond.param);
  }

  const whereClause = conditions.join(" AND ");
  const orderByClause = resolveOrderByClause(
    options.sort || "slot",
    options.order || "ASC",
    "slot"
  );

  const limit = options.limit || 10;
  const offset = options.offset || 0;
  const limitParam = paramIndex++;
  const offsetParam = paramIndex++;

  const countQuery = `
    SELECT COUNT(*)::int AS total
    FROM readings
    WHERE ${whereClause}
  `;

  const dataQuery = `
    SELECT
      id,
      reading_date AS date,
      slot,
      value
    FROM readings
    WHERE ${whereClause}
    ORDER BY ${orderByClause}
    LIMIT $${limitParam} OFFSET $${offsetParam}
  `;

  const [countResult, dataResult] = await Promise.all([
    pool.query(countQuery, params),
    pool.query(dataQuery, [...params, limit, offset]),
  ]);

  return {
    rows: dataResult.rows,
    total: countResult.rows[0].total,
  };
};

module.exports = {
  getRangeStats,
  getDailyDetails,
};
