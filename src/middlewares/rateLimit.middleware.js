const rateLimit = require("express-rate-limit");
const { env } = require("../config/environment");
const { sendError } = require("../utils/ApiResponse");

/**
 * Note: express-rate-limit uses an in-memory store by default, which is
 * suitable for a single-instance assessment deployment. Multi-instance
 * production deployments should plug in a shared store (e.g., Redis)
 * so limits are enforced consistently across all nodes.
 */

const createRateLimitHandler = (message) => (req, res) => {
  return sendError(res, 429, message, []);
};

const generalApiLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_GENERAL_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: createRateLimitHandler(
    "Too many requests from this IP. Please try again later."
  ),
});

// Counts ONLY failed login attempts (status >= 400) so legitimate users
// who sign in successfully are never locked out unnecessarily.
const loginRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_AUTH_LOGIN_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: createRateLimitHandler(
    "Too many failed login attempts. Please wait 15 minutes and try again."
  ),
});

const signupRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_AUTH_SIGNUP_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: createRateLimitHandler(
    "Too many signup requests from this IP. Please try again later."
  ),
});

const readingMutationLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_READING_MUTATION_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: createRateLimitHandler(
    "Too many reading changes in a short period. Please slow down and try again."
  ),
});

module.exports = {
  generalApiLimiter,
  loginRateLimiter,
  signupRateLimiter,
  readingMutationLimiter,
};
