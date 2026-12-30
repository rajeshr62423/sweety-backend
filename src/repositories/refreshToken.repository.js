const { pool } = require("../config/database");

const REFRESH_COLUMNS = `
  id,
  user_id,
  token_hash,
  remember_me,
  expires_at,
  revoked_at,
  replaced_by_hash,
  created_at
`;

const createToken = async (
  { userId, tokenHash, rememberMe, expiresAt },
  client = pool
) => {
  const query = `
    INSERT INTO refresh_tokens (user_id, token_hash, remember_me, expires_at)
    VALUES ($1, $2, $3, $4)
    RETURNING ${REFRESH_COLUMNS}
  `;

  const result = await client.query(query, [
    userId,
    tokenHash,
    Boolean(rememberMe),
    expiresAt,
  ]);
  return result.rows[0];
};

const findByHash = async (tokenHash, client = pool, options = {}) => {
  const lockClause = options.forUpdate ? " FOR UPDATE" : "";
  const query = `
    SELECT ${REFRESH_COLUMNS}
    FROM refresh_tokens
    WHERE token_hash = $1
    LIMIT 1${lockClause}
  `;

  const result = await client.query(query, [tokenHash]);
  return result.rows[0] || null;
};

const revokeById = async (id, replacedByHash = null, client = pool) => {
  const query = `
    UPDATE refresh_tokens
    SET
      revoked_at = COALESCE(revoked_at, NOW()),
      replaced_by_hash = COALESCE($2, replaced_by_hash)
    WHERE id = $1
    RETURNING id
  `;

  const result = await client.query(query, [id, replacedByHash]);
  return result.rows[0] || null;
};

const revokeByHash = async (tokenHash, client = pool) => {
  const query = `
    UPDATE refresh_tokens
    SET revoked_at = COALESCE(revoked_at, NOW())
    WHERE token_hash = $1
    RETURNING id
  `;

  const result = await client.query(query, [tokenHash]);
  return result.rows[0] || null;
};

const revokeAllForUser = async (userId, client = pool) => {
  const query = `
    UPDATE refresh_tokens
    SET revoked_at = NOW()
    WHERE user_id = $1 AND revoked_at IS NULL
  `;

  await client.query(query, [userId]);
};

module.exports = {
  createToken,
  findByHash,
  revokeById,
  revokeByHash,
  revokeAllForUser,
};
