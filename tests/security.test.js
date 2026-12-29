const express = require("express");
const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../src/app");
const { env } = require("../src/config/environment");
const {
  buildEnforceHttps,
  buildHelmetConfig,
} = require("../src/config/security");
const errorMiddleware = require("../src/middlewares/error.middleware");
const ApiError = require("../src/utils/ApiError");
const { ApiResponse } = require("../src/utils/ApiResponse");
const { closePool } = require("./helpers/testDb");

afterAll(async () => {
  await closePool();
});

describe("Security & Hardening", () => {
  const validToken = jwt.sign(
    {
      sub: "11111111-1111-4111-8111-111111111111",
      email: "sec@example.com",
      name: "Security User",
    },
    env.JWT_SECRET,
    { expiresIn: "15m" }
  );

  it("sets Helmet security headers, strict API CSP, and hides X-Powered-By", async () => {
    const res = await request(app).get("/api/non-existent-route");

    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["cross-origin-resource-policy"]).toBe("same-site");
    expect(res.headers["cross-origin-opener-policy"]).toBe("same-origin");

    const csp = res.headers["content-security-policy"];
    expect(csp).toBeDefined();
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it("enables HSTS and upgrade-insecure-requests CSP in production mode", async () => {
    const prodApp = express();
    prodApp.use(buildHelmetConfig(true));
    prodApp.use(buildEnforceHttps(true));
    prodApp.get("/ping", (req, res) => ApiResponse.ok(res, { pong: true }));
    prodApp.post("/submit", (req, res) => ApiResponse.ok(res, { saved: true }));
    prodApp.use(errorMiddleware);

    // HTTPS request via reverse proxy header succeeds and carries HSTS + CSP
    const httpsRes = await request(prodApp)
      .get("/ping")
      .set("X-Forwarded-Proto", "https");
    expect(httpsRes.status).toBe(200);
    expect(httpsRes.headers["strict-transport-security"]).toBe(
      "max-age=31536000; includeSubDomains; preload"
    );
    expect(httpsRes.headers["content-security-policy"]).toContain(
      "upgrade-insecure-requests"
    );

    // Plaintext HTTP GET redirects to HTTPS
    const httpGet = await request(prodApp)
      .get("/ping")
      .set("Host", "api.sweety.test");
    expect(httpGet.status).toBe(301);
    expect(httpGet.headers.location).toBe("https://api.sweety.test/ping");

    // Plaintext HTTP POST is rejected with standardized 403
    const httpPost = await request(prodApp).post("/submit");
    expect(httpPost.status).toBe(403);
    expect(httpPost.body).toMatchObject({
      success: false,
      errors: [],
    });
  });

  it("blocks unauthenticated access to protected reading and report routes", async () => {
    const endpoints = [
      ["get", "/api/readings"],
      ["post", "/api/readings"],
      ["get", "/api/readings/11111111-1111-4111-8111-111111111111"],
      ["put", "/api/readings/11111111-1111-4111-8111-111111111111"],
      ["delete", "/api/readings/11111111-1111-4111-8111-111111111111"],
      ["get", "/api/reports/daily?date=2026-10-15"],
      ["get", "/api/reports/month-to-date?date=2026-10-15"],
      ["get", "/api/reports/monthly?date=2026-10-15"],
      ["get", "/api/auth/me"],
    ];

    for (const [method, url] of endpoints) {
      const res = await request(app)[method](url);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(Array.isArray(res.body.errors)).toBe(true);
    }
  });

  it("rejects invalid UUID parameters with 400", async () => {
    const res = await request(app)
      .get("/api/readings/not-a-uuid")
      .set("Authorization", `Bearer ${validToken}`);

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.errors.length).toBeGreaterThan(0);
  });

  it("rejects SQL injection payloads in query parameters and UUID params", async () => {
    const sqliDate = await request(app)
      .get("/api/readings?date=' OR '1'='1")
      .set("Authorization", `Bearer ${validToken}`);
    expect(sqliDate.status).toBe(400);

    const sqliSlot = await request(app)
      .get("/api/readings?slot=MORNING;DROP TABLE readings;--")
      .set("Authorization", `Bearer ${validToken}`);
    expect(sqliSlot.status).toBe(400);

    const sqliId = await request(app)
      .get("/api/readings/1' OR 1=1--")
      .set("Authorization", `Bearer ${validToken}`);
    expect(sqliId.status).toBe(400);
  });

  it("rejects malformed JSON bodies cleanly with 400", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send("{invalid-json");

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      success: false,
      errors: [],
    });
    expect(res.body.message).toMatch(/Malformed JSON/i);
  });

  it("rejects oversized JSON request bodies with standardized 413 response", async () => {
    const oversizedPayload = {
      name: "A".repeat(120 * 1024),
      email: "big@example.com",
      password: "Password123",
    };

    const res = await request(app)
      .post("/api/auth/signup")
      .send(oversizedPayload);

    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({
      success: false,
      errors: [],
    });
    expect(res.body.message).toMatch(/maximum allowed size/i);
  });

  it("rejects spoofed user_id field on reading creation via strict validation", async () => {
    const res = await request(app)
      .post("/api/readings")
      .set("Authorization", `Bearer ${validToken}`)
      .send({
        date: "2026-10-15",
        slot: "MORNING",
        value: 100,
        user_id: "22222222-2222-4222-8222-222222222222",
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("returns 404 for unknown routes with consistent error format", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      success: false,
      errors: [],
    });
  });

  it("allows configured CORS origins and rejects disallowed origins with 403", async () => {
    const allowed = await request(app)
      .get("/api/does-not-exist")
      .set("Origin", "http://localhost:5173");
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173"
    );
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

    const blocked = await request(app)
      .get("/api/non-existent")
      .set("Origin", "https://malicious.example.com");
    expect(blocked.status).toBe(403);
    expect(blocked.body).toMatchObject({
      success: false,
      errors: [],
    });
  });

  it("produces consistent envelopes via ApiResponse and ApiError factories", async () => {
    const testApp = express();
    testApp.get("/ok", (req, res) =>
      ApiResponse.ok(res, { id: 1 }, "Fetched.")
    );
    testApp.post("/created", (req, res) =>
      ApiResponse.created(res, { id: 2 }, "Created.")
    );
    testApp.get("/list", (req, res) =>
      ApiResponse.paginated(
        res,
        [{ id: 1 }],
        { total_records: 1, current_page: 1, per_page: 10, total_pages: 1 }
      )
    );
    testApp.get("/bad", (req, res, next) =>
      next(
        ApiError.badRequest("Validation failed", [
          { field: "value", message: "Required" },
        ])
      )
    );
    testApp.use(errorMiddleware);

    const okRes = await request(testApp).get("/ok");
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({
      success: true,
      message: "Fetched.",
      data: { id: 1 },
    });

    const createdRes = await request(testApp).post("/created");
    expect(createdRes.status).toBe(201);
    expect(createdRes.body).toEqual({
      success: true,
      message: "Created.",
      data: { id: 2 },
    });

    const listRes = await request(testApp).get("/list");
    expect(listRes.status).toBe(200);
    expect(listRes.body).toEqual({
      success: true,
      data: [{ id: 1 }],
      pagination: {
        total_records: 1,
        current_page: 1,
        per_page: 10,
        total_pages: 1,
      },
    });

    const errRes = await request(testApp).get("/bad");
    expect(errRes.status).toBe(400);
    expect(errRes.body).toEqual({
      success: false,
      message: "Validation failed",
      errors: [{ field: "value", message: "Required" }],
    });
  });
});
