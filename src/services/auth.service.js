const crypto = require("crypto");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { withTransaction } = require("../config/database");
const { env } = require("../config/environment");
const refreshTokenRepository = require("../repositories/refreshToken.repository");
const userRepository = require("../repositories/user.repository");
const ApiError = require("../utils/ApiError");

function toSafeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

function generateAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
    },
    env.JWT_SECRET,
    {
      expiresIn: env.ACCESS_TOKEN_EXPIRES_IN,
    }
  );
}

function generateOpaqueRefreshToken() {
  return crypto.randomBytes(64).toString("base64url");
}

function hashRefreshToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

function getRefreshTtlMs(rememberMe) {
  if (rememberMe) {
    return env.REFRESH_REMEMBER_DAYS * 24 * 60 * 60 * 1000;
  }
  return env.REFRESH_SESSION_HOURS * 60 * 60 * 1000;
}

async function issueSessionTokens(user, rememberMe = false, client) {
  const safeRemember = Boolean(rememberMe);
  const accessToken = generateAccessToken(user);
  const refreshToken = generateOpaqueRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const refreshMaxAgeMs = getRefreshTtlMs(safeRemember);
  const expiresAt = new Date(Date.now() + refreshMaxAgeMs);

  await refreshTokenRepository.createToken(
    {
      userId: user.id,
      tokenHash,
      rememberMe: safeRemember,
      expiresAt,
    },
    client
  );

  return {
    user: toSafeUser(user),
    token: accessToken,
    rememberMe: safeRemember,
    refreshToken,
    refreshMaxAgeMs,
    tokenHash,
  };
}

const signup = async ({ name, email, password, rememberMe = false }) => {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedName = name.trim();

  const existing = await userRepository.findByEmail(normalizedEmail);
  if (existing) {
    throw new ApiError(409, "An account with this email already exists.", [
      { field: "email", message: "An account with this email already exists." },
    ]);
  }

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_SALT_ROUNDS);

  const user = await userRepository.createUser({
    name: normalizedName,
    email: normalizedEmail,
    passwordHash,
  });

  return issueSessionTokens(user, rememberMe);
};

const login = async ({ email, password, rememberMe = false }) => {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await userRepository.findByEmail(normalizedEmail);

  // Generic error message for both missing user and wrong password
  // to prevent account/email enumeration.
  const invalidError = new ApiError(401, "Invalid email or password.");

  if (!user) {
    throw invalidError;
  }

  const isPasswordValid = await bcrypt.compare(password, user.password_hash);
  if (!isPasswordValid) {
    throw invalidError;
  }

  return issueSessionTokens(user, rememberMe);
};

/**
 * Validates and rotates an opaque refresh token atomically inside a transaction.
 * - Detects reuse of an already-revoked token and revokes all sessions for the user.
 * - Rejects expired tokens and marks them revoked.
 * - Preserves the original remember_me flag across rotations.
 */
const refreshSession = async (rawRefreshToken) => {
  if (!rawRefreshToken || typeof rawRefreshToken !== "string") {
    throw new ApiError(401, "Session expired. Please sign in again.");
  }

  const incomingHash = hashRefreshToken(rawRefreshToken);

  const outcome = await withTransaction(async (client) => {
    const stored = await refreshTokenRepository.findByHash(
      incomingHash,
      client,
      { forUpdate: true }
    );

    if (!stored) {
      return {
        error: new ApiError(401, "Session expired. Please sign in again."),
      };
    }

    // Reuse detection: return the error instead of throwing inside withTransaction
    // so COMMIT persists the cascaded revokeAllForUser update in PostgreSQL.
    if (stored.revoked_at) {
      await refreshTokenRepository.revokeAllForUser(stored.user_id, client);
      return {
        error: new ApiError(401, "Session invalidated. Please sign in again."),
      };
    }

    if (new Date(stored.expires_at).getTime() <= Date.now()) {
      await refreshTokenRepository.revokeById(stored.id, null, client);
      return {
        error: new ApiError(401, "Session expired. Please sign in again."),
      };
    }

    const user = await userRepository.findSafeById(stored.user_id, client);
    if (!user) {
      await refreshTokenRepository.revokeAllForUser(stored.user_id, client);
      return {
        error: new ApiError(401, "User account no longer exists."),
      };
    }

    const nextSession = await issueSessionTokens(
      user,
      stored.remember_me,
      client
    );
    await refreshTokenRepository.revokeById(
      stored.id,
      nextSession.tokenHash,
      client
    );

    return { session: nextSession };
  });

  if (outcome.error) {
    throw outcome.error;
  }

  return outcome.session;
};

const logout = async (rawRefreshToken) => {
  if (!rawRefreshToken || typeof rawRefreshToken !== "string") {
    return;
  }

  const tokenHash = hashRefreshToken(rawRefreshToken);
  await refreshTokenRepository.revokeByHash(tokenHash);
};

const getCurrentUser = async (userId) => {
  const user = await userRepository.findSafeById(userId);
  if (!user) {
    throw new ApiError(401, "User account no longer exists.");
  }
  return toSafeUser(user);
};

module.exports = {
  signup,
  login,
  refreshSession,
  logout,
  getCurrentUser,
  generateAccessToken,
  hashRefreshToken,
};
