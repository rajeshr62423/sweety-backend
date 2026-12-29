const helmet = require("helmet");
const cors = require("cors");
const { env } = require("./environment");
const ApiError = require("../utils/ApiError");

const ALLOWED_SLOTS = Object.freeze([
  "MORNING",
  "AFTER_BREAKFAST",
  "AFTER_LUNCH",
  "AFTER_DINNER",
]);

const GLUCOSE_MIN = 40;
const GLUCOSE_MAX = 600;
const MAX_READINGS_PER_DAY = 4;

/**
 * Builds Helmet configuration with strict REST API CSP headers.
 * HSTS is enabled strictly in production (HTTPS deployments) so local HTTP dev
 * environments are never locked into HTTPS by browsers.
 */
function buildHelmetConfig(isProduction = env.IS_PRODUCTION) {
  const cspDirectives = {
    defaultSrc: ["'none'"],
    scriptSrc: ["'none'"],
    styleSrc: ["'none'"],
    imgSrc: ["'none'"],
    objectSrc: ["'none'"],
    baseUri: ["'none'"],
    formAction: ["'none'"],
    frameAncestors: ["'none'"],
  };

  if (isProduction) {
    cspDirectives.upgradeInsecureRequests = [];
  } else {
    cspDirectives.upgradeInsecureRequests = null;
  }

  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: cspDirectives,
    },
    strictTransportSecurity: isProduction
      ? {
          maxAge: 31536000, // 1 year
          includeSubDomains: true,
          preload: true,
        }
      : false,
    frameguard: { action: "deny" },
    noSniff: true,
    referrerPolicy: { policy: "no-referrer" },
    crossOriginResourcePolicy: { policy: "same-site" },
    crossOriginOpenerPolicy: { policy: "same-origin" },
  });
}

const helmetConfig = buildHelmetConfig(env.IS_PRODUCTION);

/**
 * Enforces HTTPS in production deployments (supports reverse proxies via x-forwarded-proto).
 * Redirects safe GET/HEAD requests with 301 and rejects non-idempotent HTTP requests with 403
 * to prevent accidental credential/data transmission over plaintext HTTP.
 */
function buildEnforceHttps(enabled = env.SHOULD_FORCE_HTTPS) {
  return (req, res, next) => {
    if (!enabled) {
      return next();
    }

    const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
      .split(",")[0]
      .trim()
      .toLowerCase();

    if (req.secure || forwardedProto === "https") {
      return next();
    }

    if (req.method === "GET" || req.method === "HEAD") {
      const host = req.headers.host;
      if (host) {
        return res.redirect(301, `https://${host}${req.originalUrl}`);
      }
    }

    return next(ApiError.forbidden("HTTPS is required for this endpoint."));
  };
}

const enforceHttps = buildEnforceHttps(env.SHOULD_FORCE_HTTPS);

const corsOptions = {
  origin(origin, callback) {
    // Allow non-browser clients (curl, server-to-server, Supertest) with no Origin header
    if (!origin) {
      return callback(null, true);
    }

    if (env.ALLOWED_ORIGINS.includes(origin)) {
      return callback(null, true);
    }

    return callback(ApiError.forbidden("Not allowed by CORS policy."), false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  maxAge: 86400,
};

const corsMiddleware = cors(corsOptions);

module.exports = {
  ALLOWED_SLOTS,
  GLUCOSE_MIN,
  GLUCOSE_MAX,
  MAX_READINGS_PER_DAY,
  buildHelmetConfig,
  helmetConfig,
  buildEnforceHttps,
  enforceHttps,
  corsMiddleware,
  corsOptions,
};
