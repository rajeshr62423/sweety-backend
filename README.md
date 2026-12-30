# Sweety — Backend API (Node.js + Express + PostgreSQL)

Production-quality REST API for **Sweety — Blood Glucose Tracker**, built with a clean layered architecture, PostgreSQL transactions & advisory locks, JWT authentication, ownership-based authorization, Zod validation pipelines, rate limiting, and Jest + Supertest tests.

## 1. Architecture

```text
backend/
├── src/
│   ├── config/          # Environment validation (Zod), pg Pool, Helmet & CORS
│   ├── controllers/     # Thin HTTP handlers wrapped in asyncHandler
│   ├── services/        # Business logic, bcrypt/JWT, refresh rotation, transactions, report rules
│   ├── repositories/    # Parameterized PostgreSQL queries (user, reading, report, refreshToken)
│   ├── routes/          # Endpoint definitions with composed middlewares
│   ├── middlewares/     # Auth guard, ownership guard, Zod pipe, queryParams, rate limits, error & 404
│   ├── validators/      # Strict Zod v4 schemas (body, query, params)
│   ├── utils/           # ApiError, ApiResponse, asyncHandler, cookie.utils, date.utils, queryParams.utils
│   ├── database/
│   │   ├── migrations/  # Versioned SQL migrations (001_initial_schema.sql, 002_refresh_tokens.sql)
│   │   ├── seeds/       # Idempotent demo seed script
│   │   ├── migrate.js   # Migration runner with schema_migrations tracking
│   │   └── schema.sql   # Canonical schema reference
│   ├── app.js           # Express application wiring
│   └── server.js        # Startup DB probe & graceful shutdown
├── tests/
│   ├── auth.test.js
│   ├── critical-checks.test.js
│   ├── queryParams.test.js
│   ├── readings.test.js
│   ├── remember-me.test.js
│   ├── reports.test.js
│   ├── security.test.js
│   └── unit.validation-security.test.js
├── .env.example
└── package.json
```

### Engineering Concepts Demonstrated

| Concept | Implementation | Why |
|---|---|---|
| Authentication Guard | `middlewares/authenticate.middleware.js` | Verifies Bearer JWT signature/expiry and sets `req.user`. |
| Authorization Guard | `middlewares/authorize.middleware.js` | Enforces record ownership (`user_id === req.user.id`); returns `404` for missing or cross-user records to prevent IDOR enumeration. |
| Validation Pipes | `middlewares/validate.middleware.js` + `validators/*.js` | Zod `safeParse` pipeline validates `body`, `query`, and `params` before controllers run. |
| Rate Limiting | `middlewares/rateLimit.middleware.js` | Separate limits for general API, failed logins (`skipSuccessfulRequests: true`), signups, and reading mutations. |
| Separation of Concerns | Routes → Controllers → Services → Repositories | Keeps SQL out of controllers/services and business logic out of HTTP handlers. |
| Query Optimization | Composite index `(user_id, reading_date DESC, created_at DESC)`, explicit columns, SQL `MAX`/`MIN`/`AVG`/`COUNT`, `LIMIT`/`OFFSET` | Avoids `SELECT *`, N+1 queries, and JS-side report aggregation. |
| Concurrency & Transactions | `withTransaction` + `pg_advisory_xact_lock(hashtext(userId), hashtext(date))` | Guarantees concurrent writes cannot bypass the 4-readings/day limit; sorted multi-date locking prevents deadlocks on date updates. |
| Error Handling | `ApiError` + `error.middleware.js` | Maps PostgreSQL codes (`23505`, `23503`, `23514`, `22P02`) safely without exposing SQL, credentials, or stack traces in production. |

## 2. Technology Stack

- Node.js (CommonJS) & Express 4
- PostgreSQL with `pg` (node-postgres connection pool; `DATE` OID 1082 returned as exact `YYYY-MM-DD` strings)
- `bcrypt` (`^6.0.0`) for password hashing (N-API prebuilds, zero `node-pre-gyp`/`tar` transitive dependency)
- `jsonwebtoken` for short-lived access JWT signing/verification (`15m` default) + opaque SHA-256-hashed `HttpOnly` refresh cookies
- `zod` (`^4.6.7`) for request and environment validation
- `express-rate-limit`, `helmet`, `cors`, `dotenv`
- `jest` & `supertest`

## 3. Database Schema

### `users`
- `id` UUID primary key (`gen_random_uuid()`)
- `name` VARCHAR(80) not null
- `email` VARCHAR(255) not null (case-insensitive unique index on `LOWER(email)`)
- `password_hash` VARCHAR(255) not null
- `created_at`, `updated_at` TIMESTAMPTZ

### `readings`
- `id` UUID primary key
- `user_id` UUID FK → `users(id) ON DELETE CASCADE` (deliberate policy: deleting a user removes their private health records)
- `reading_date` DATE not null (`CHECK (reading_date <= CURRENT_DATE)`)
- `slot` VARCHAR(32) not null (`MORNING`, `AFTER_BREAKFAST`, `AFTER_LUNCH`, `AFTER_DINNER`)
- `value` INTEGER not null (`CHECK (value >= 40 AND value <= 600)`)
- `UNIQUE (user_id, reading_date, slot)`
- Indexes: `idx_readings_user_id`, `idx_readings_reading_date`, `idx_readings_user_date_created`

### `refresh_tokens` (`002_refresh_tokens.sql`)
- `id` UUID primary key
- `user_id` UUID FK → `users(id) ON DELETE CASCADE`
- `token_hash` CHAR(64) not null unique (SHA-256 digest of opaque refresh token; raw token is never persisted)
- `remember_me` BOOLEAN not null default `FALSE`
- `expires_at` TIMESTAMPTZ not null
- `revoked_at` TIMESTAMPTZ nullable
- `replaced_by_hash` CHAR(64) nullable (rotation chain for reuse detection)
- `created_at` TIMESTAMPTZ not null default `NOW()`
- Indexes: `idx_refresh_tokens_user_id`, `idx_refresh_tokens_expires_at`

## 4. Setup & Commands

```bash
cd backend
npm install
cp .env.example .env
# Edit .env with your PostgreSQL credentials and a strong JWT_SECRET
npm run migrate
npm run seed
npm run dev
```

Demo account created by `npm run seed`:
- **Email:** `demo@sweety.test`
- **Password:** `Sweety123` (10 sample readings across today, yesterday, 2 days ago, and 35 days ago)

Production startup:

```bash
npm start
```

Running the Frontend Client (companion repository: [sweety-frontend](https://github.com/rajeshr62423/sweety-frontend)):

```bash
git clone https://github.com/rajeshr62423/sweety-frontend.git
cd sweety-frontend
npm install
cp .env.example .env
# Ensure VITE_API_BASE_URL=http://localhost:5000/api and VITE_WITH_CREDENTIALS=true
npm run dev
```

Health check:

```http
GET /health
```

## 5. Date & Timezone Policy

- All API dates use strict calendar-validated `YYYY-MM-DD` strings (invalid dates like `2026-02-30` are rejected).
- `APP_TIMEZONE` (default `UTC`) controls "today" for future-date rejection.
- PostgreSQL `DATE` OID `1082` is parsed directly as a string so dates never shift across timezones.
- The database column `reading_date` is exposed as `date` in JSON payloads to match the frontend API contract.

## 6. API Endpoints

### Auth (`/api/auth`)

#### `POST /api/auth/signup`
Request:
```json
{ "name": "Alice", "email": "alice@example.com", "password": "StrongPassword123", "rememberMe": false }
```
Response (`201`):
```json
{
  "success": true,
  "message": "Account created successfully.",
  "data": {
    "user": { "id": "uuid", "name": "Alice", "email": "alice@example.com", "created_at": "...", "updated_at": "..." },
    "token": "<jwt>",
    "rememberMe": false
  }
}
```
Also sets an `HttpOnly`, `SameSite=Lax`, `Path=/api/auth` refresh cookie (`Secure` in production or when `SameSite=none`).

#### `POST /api/auth/login`
Request:
```json
{ "email": "alice@example.com", "password": "StrongPassword123", "rememberMe": true }
```
Returns `200` with `{ success, message, data: { user, token, rememberMe } }` and sets the `HttpOnly` refresh cookie (persistent `Max-Age` when `rememberMe: true`, browser session cookie when `false`), or generic `401` on invalid credentials.

#### `POST /api/auth/refresh` (HttpOnly refresh cookie)
Atomically validates and rotates the opaque refresh token inside a PostgreSQL transaction, preserving the original `remember_me` flag and returning a new short-lived access JWT. Reusing an already-revoked token commits `revokeAllForUser` and returns `401`.

#### `POST /api/auth/logout` (works with or without Bearer token)
Revokes the refresh token hash from the cookie (if present), clears the `HttpOnly` refresh cookie, and returns `200` `{ success: true, message: "Logged out successfully." }`.

#### `GET /api/auth/me` (Bearer token)
Returns `200` `{ success: true, data: { user } }`.

### Readings (`/api/readings` — Bearer token required)

- `POST /api/readings` — `{ date: "YYYY-MM-DD", slot: "MORNING", value: 95 }` → `201`
- `GET /api/readings?page=1&limit=10&sort=date&order=desc&count=all&search=lunch&date=YYYY-MM-DD&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&slot=MORNING` → `200`
  - Supported reusable query params (via `parseQueryParams` middleware):
    - `page` (positive integer; default `1`)
    - `limit` (positive integer, clamped to `MAX_PAGE_LIMIT`; default `DEFAULT_PAGE_LIMIT=10`)
    - `count` (`all` subject to `MAX_COUNT_ALL_LIMIT=1000`, or a positive integer overriding `limit`)
    - `sort` (strictly allowlisted: `date`, `reading_date`, `slot`, `value`, `created_at`, `updated_at`; default `date`)
    - `order` (`ASC` or `DESC`, case-insensitive; default `DESC`)
    - `search` (trimmed, control-char stripped, capped at 100 chars, SQL `LIKE` wildcards escaped)
  ```json
  {
    "success": true,
    "data": [{ "id": "uuid", "date": "2026-10-15", "slot": "MORNING", "value": 95, "created_at": "...", "updated_at": "..." }],
    "pagination": {
      "total_records": 25,
      "current_page": 1,
      "per_page": 10,
      "total_pages": 3
    }
  }
  ```
- `GET /api/readings/:id` → `200` or `404`
- `PUT /api/readings/:id` — `{ date, slot, value }` → `200` / `404` / `409`
- `DELETE /api/readings/:id` → `200` or `404`

### Reports (`/api/reports` — Bearer token required)

- `GET /api/reports/daily?date=2026-10-15&page=1&limit=10&sort=slot&order=asc&count=all&search=lunch` → returns `{ success, data: { highest, lowest, average, count, startDate, endDate, readings: [{ id, date, slot, value }] }, pagination: { total_records, current_page, per_page, total_pages } }` (summary stats always reflect the full day's readings)
- `GET /api/reports/month-to-date?date=2026-10-15` → `{ highest, lowest, average, count, startDate: "2026-10-01", endDate: "2026-10-15" }`
- `GET /api/reports/monthly?date=2026-10-15` → `{ highest, lowest, average, count, startDate: "2026-09-01", endDate: "2026-09-30" }`

Empty periods return `count: 0` and `null` statistics (`highest`, `lowest`, `average`).

## 7. Rate-Limiting Policies

| Scope | Default Window | Default Limit | Notes |
|---|---|---|---|
| General `/api/*` | 15 min | 100 req / IP | Protects against flooding. |
| `POST /api/auth/login` | 15 min | 5 **failed** attempts / IP | `skipSuccessfulRequests: true` avoids locking out valid users. |
| `POST /api/auth/signup` | 15 min | 10 req / IP | Reduces spam registration. |
| Reading mutations (`POST`/`PUT`/`DELETE`) | 15 min | 60 req / IP | Protects write endpoints. |

> The default in-memory `express-rate-limit` store is appropriate for a single-instance assessment deployment. Multi-instance production deployments should use a shared store (such as Redis).

## 8. Error Response Format

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "field": "value", "message": "Value must be between 40 and 600 mg/dl." }
  ]
}
```

## 9. Running Tests

Ensure `TEST_DATABASE_URL` points to an isolated PostgreSQL test database for full DB integration coverage:

```bash
npm test
```

## 10. Query Inspection Tip (`EXPLAIN ANALYZE`)

```sql
EXPLAIN ANALYZE
SELECT id, reading_date AS date, slot, value, created_at
FROM readings
WHERE user_id = '<user-uuid>'
ORDER BY reading_date DESC, created_at DESC
LIMIT 10 OFFSET 0;
```

This directly leverages `idx_readings_user_date_created`.

## 11. Notes

### Assumptions
- **Timezone policy:** Reading dates are stored as timezone-agnostic `DATE` values (`YYYY-MM-DD`). `APP_TIMEZONE` (default `UTC`) determines "today" when rejecting future dates.
- **Single-instance deployment:** Default in-memory `express-rate-limit` storage is suitable for a single server instance.
- **Auth model:** Short-lived Bearer access JWTs (`15m` default) stay in frontend memory; persistent/session-only `HttpOnly` refresh cookies (`SameSite=Lax`, `Path=/api/auth`) handle Remember Me and silent rotation. In cross-site production deployments, `REFRESH_COOKIE_SAMESITE=none` and HTTPS are required.
- **Glucose range & slots:** Whole integers from `40` to `600 mg/dl`, strictly 1 reading per slot per user per day and max `4` readings per day (`MORNING`, `AFTER_BREAKFAST`, `AFTER_LUNCH`, `AFTER_DINNER`).
- **Missing-record disclosure:** Requests for another user's reading ID return `404` (same as nonexistent IDs) to prevent IDOR record enumeration.
- **Password recovery:** Forgot/Reset Password UI exists on the frontend, but no SMTP/email reset API is wired yet on this server.

### What I'd Improve With More Time
- **Shared rate-limit store:** Move `express-rate-limit` to Redis for multi-instance horizontal scaling.
- **Automated DB integration in CI:** Provision an ephemeral PostgreSQL instance (`TEST_DATABASE_URL`) in GitHub Actions so all 16 `TRUNCATE`-based Jest integration specs run automatically on every PR alongside the unit/security/mocked suites.
- **Password recovery & email verification:** Add expiring hashed password-reset tokens with transactional email delivery and optional MFA.
- **Audit & cleanup job:** Add a scheduled job to prune expired/revoked rows from `refresh_tokens`.
- **PostgreSQL SSL config update:** Migrate connection URLs from `sslmode=require` to `sslmode=verify-full` ahead of `pg@9`.
- **OpenAPI / Swagger docs & ESLint:** Publish an auto-generated API spec and add ESLint + Prettier scripts in CI.
