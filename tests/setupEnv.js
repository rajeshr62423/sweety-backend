process.env.NODE_ENV = "test";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-only-super-secret-jwt-key-32chars!";
process.env.JWT_EXPIRES_IN = "1h";
process.env.BCRYPT_SALT_ROUNDS = "4";
process.env.APP_TIMEZONE = "UTC";
process.env.CORS_ORIGIN = "http://localhost:5173";
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5432/sweety_tracker_test";
process.env.TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5432/sweety_tracker_test";
process.env.RATE_LIMIT_WINDOW_MS = "900000";
process.env.RATE_LIMIT_GENERAL_MAX = "1000";
process.env.RATE_LIMIT_AUTH_LOGIN_MAX = "5";
process.env.RATE_LIMIT_AUTH_SIGNUP_MAX = "50";
process.env.RATE_LIMIT_READING_MUTATION_MAX = "100";
