const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { env } = require("../config/environment");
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
      expiresIn: env.JWT_EXPIRES_IN,
    }
  );
}

const signup = async ({ name, email, password }) => {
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

  const token = generateAccessToken(user);

  return {
    user: toSafeUser(user),
    token,
  };
};

const login = async ({ email, password }) => {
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

  const token = generateAccessToken(user);

  return {
    user: toSafeUser(user),
    token,
  };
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
  getCurrentUser,
  generateAccessToken,
};
