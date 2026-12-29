const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../src/app");
const { env } = require("../src/config/environment");
const {
  canConnectToTestDb,
  closePool,
  pool,
  resetTestDatabase,
  setupTestDatabase,
} = require("./helpers/testDb");

let dbReady = false;

beforeAll(async () => {
  dbReady = await canConnectToTestDb();
  if (dbReady) {
    await setupTestDatabase();
  }
});

beforeEach(async () => {
  if (dbReady) {
    await resetTestDatabase();
  }
});

afterAll(async () => {
  await closePool();
});

const itWithDb = (name, fn) =>
  it(name, async () => {
    if (!dbReady) {
      return;
    }
    await fn();
  });

describe("Auth API (/api/auth)", () => {
  const sampleUser = {
    name: "Alice Johnson",
    email: "Alice@Example.com",
    password: "StrongPassword123",
  };

  itWithDb("registers a user, normalizes email, hashes password, and omits password_hash", async () => {
    const res = await request(app).post("/api/auth/signup").send(sampleUser);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.email).toBe("alice@example.com");
    expect(res.body.data.user.password_hash).toBeUndefined();

    const dbRow = await pool.query(
      "SELECT password_hash FROM users WHERE email = $1",
      ["alice@example.com"]
    );
    expect(dbRow.rows[0].password_hash).not.toBe(sampleUser.password);
    expect(dbRow.rows[0].password_hash).toMatch(/^\$2[aby]\$/);
  });

  itWithDb("rejects duplicate email case-insensitively with 409", async () => {
    await request(app).post("/api/auth/signup").send(sampleUser);

    const res = await request(app)
      .post("/api/auth/signup")
      .send({ ...sampleUser, email: "ALICE@example.com" });

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
  });

  itWithDb("logs in with valid credentials and returns JWT", async () => {
    await request(app).post("/api/auth/signup").send(sampleUser);

    const res = await request(app).post("/api/auth/login").send({
      email: "alice@example.com",
      password: sampleUser.password,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.password_hash).toBeUndefined();
  });

  itWithDb("returns generic 401 for wrong password and unknown email", async () => {
    await request(app).post("/api/auth/signup").send(sampleUser);

    const wrongPass = await request(app).post("/api/auth/login").send({
      email: "alice@example.com",
      password: "WrongPassword",
    });
    const unknownEmail = await request(app).post("/api/auth/login").send({
      email: "nobody@example.com",
      password: "WrongPassword",
    });

    expect(wrongPass.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPass.body.message).toBe(unknownEmail.body.message);
  });

  itWithDb("rejects missing and expired JWTs on GET /api/auth/me", async () => {
    const missingRes = await request(app).get("/api/auth/me");
    expect(missingRes.status).toBe(401);

    const expiredToken = jwt.sign(
      { sub: "00000000-0000-4000-8000-000000000001", email: "a@b.com" },
      env.JWT_SECRET,
      { expiresIn: -10 }
    );

    const expiredRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
  });

  itWithDb("rate-limits after 5 failed login attempts from the same IP", async () => {
    for (let i = 0; i < 5; i += 1) {
      const failRes = await request(app).post("/api/auth/login").send({
        email: "ratelimit@example.com",
        password: "incorrect",
      });
      expect(failRes.status).toBe(401);
    }

    const blockedRes = await request(app).post("/api/auth/login").send({
      email: "ratelimit@example.com",
      password: "incorrect",
    });

    expect(blockedRes.status).toBe(429);
    expect(blockedRes.body.success).toBe(false);
    expect(blockedRes.headers["ratelimit-limit"]).toBeDefined();
  });
});
