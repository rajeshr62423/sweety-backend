const path = require("path");
const dotenv = require("dotenv");
const { z } = require("zod");

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),

  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .default("postgresql://postgres:postgres@localhost:5432/sweety_tracker"),
  TEST_DATABASE_URL: z.string().optional(),
  DB_SSL: z
    .string()
    .optional()
    .transform((val) => val === "true"),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),

  JWT_SECRET: z
    .string()
    .min(16, "JWT_SECRET must be at least 16 characters long"),
  JWT_EXPIRES_IN: z.string().min(1).default("15m"),
  JWT_ACCESS_EXPIRES_IN: z.string().min(1).optional(),
  REFRESH_SESSION_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  REFRESH_REMEMBER_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  REFRESH_COOKIE_NAME: z.string().min(1).default("sweety_refresh_token"),
  REFRESH_COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),

  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  APP_TIMEZONE: z.string().default("UTC"),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  RATE_LIMIT_GENERAL_MAX: z.coerce.number().int().min(1).default(100),
  RATE_LIMIT_AUTH_LOGIN_MAX: z.coerce.number().int().min(1).default(5),
  RATE_LIMIT_AUTH_SIGNUP_MAX: z.coerce.number().int().min(1).default(10),
  RATE_LIMIT_READING_MUTATION_MAX: z.coerce.number().int().min(1).default(60),

  BODY_LIMIT: z.string().default("100kb"),
  FORCE_HTTPS: z
    .string()
    .optional()
    .transform((val) => (val === undefined ? undefined : val === "true")),

  DEFAULT_PAGE_LIMIT: z.coerce.number().int().min(1).max(100).default(10),
  MAX_PAGE_LIMIT: z.coerce.number().int().min(1).max(1000).default(100),
  MAX_COUNT_ALL_LIMIT: z.coerce.number().int().min(1).max(10000).default(1000),
});

function loadEnvironment(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;
  const activeDatabaseUrl =
    data.NODE_ENV === "test" && data.TEST_DATABASE_URL
      ? data.TEST_DATABASE_URL
      : data.DATABASE_URL;

  const allowedOrigins = data.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return Object.freeze({
    ...data,
    ACCESS_TOKEN_EXPIRES_IN: data.JWT_ACCESS_EXPIRES_IN || "15m",
    REFRESH_COOKIE_SECURE:
      data.NODE_ENV === "production" || data.REFRESH_COOKIE_SAMESITE === "none",
    ACTIVE_DATABASE_URL: activeDatabaseUrl,
    ALLOWED_ORIGINS: allowedOrigins,
    IS_PRODUCTION: data.NODE_ENV === "production",
    IS_TEST: data.NODE_ENV === "test",
    SHOULD_FORCE_HTTPS:
      data.FORCE_HTTPS !== undefined
        ? data.FORCE_HTTPS
        : data.NODE_ENV === "production",
  });
}

const env = loadEnvironment();

module.exports = { env, loadEnvironment };
