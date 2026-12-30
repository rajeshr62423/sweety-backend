const { pool } = require("../config/database");

const findByEmail = async (email) => {
  const query = `
    SELECT
      id,
      name,
      email,
      password_hash,
      created_at,
      updated_at
    FROM users
    WHERE LOWER(email) = LOWER($1)
    LIMIT 1
  `;

  const result = await pool.query(query, [email]);
  return result.rows[0] || null;
};

const findSafeById = async (id, client = pool) => {
  const query = `
    SELECT
      id,
      name,
      email,
      created_at,
      updated_at
    FROM users
    WHERE id = $1
    LIMIT 1
  `;

  const result = await client.query(query, [id]);
  return result.rows[0] || null;
};

const createUser = async ({ name, email, passwordHash }) => {
  const query = `
    INSERT INTO users (name, email, password_hash)
    VALUES ($1, $2, $3)
    RETURNING
      id,
      name,
      email,
      created_at,
      updated_at
  `;

  const result = await pool.query(query, [name, email, passwordHash]);
  return result.rows[0];
};

module.exports = {
  findByEmail,
  findSafeById,
  createUser,
};
