const jwt = require("jsonwebtoken");
const { env } = require("../config/environment");
const ApiError = require("../utils/ApiError");

/**
 * Authentication Guard (Express middleware equivalent of a NestJS AuthGuard).
 * Verifies the Bearer JWT signature and expiration, then attaches req.user.
 */
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next(new ApiError(401, "Authentication required. Missing Bearer token."));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new ApiError(401, "Authentication required. Token is empty."));
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);

    if (!decoded || !decoded.sub) {
      return next(new ApiError(401, "Invalid authentication token."));
    }

    req.user = {
      id: decoded.sub,
      email: decoded.email,
      name: decoded.name,
    };

    return next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return next(new ApiError(401, "Authentication token has expired."));
    }
    return next(new ApiError(401, "Invalid authentication token."));
  }
};

module.exports = authenticate;
