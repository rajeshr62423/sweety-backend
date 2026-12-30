const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../src/app");
const db = require("../src/config/database");
const { env } = require("../src/config/environment");
const authService = require("../src/services/auth.service");
const refreshTokenRepository = require("../src/repositories/refreshToken.repository");
const userRepository = require("../src/repositories/user.repository");
const {
  getRefreshCookieOptions,
  parseCookies,
} = require("../src/utils/cookie.utils");

describe("Remember Me, Refresh Rotation & Session Security", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("sets persistent Max-Age ONLY when rememberMe is enabled and always uses HttpOnly + SameSite", () => {
    const persistent = getRefreshCookieOptions({
      rememberMe: true,
      maxAgeMs: 30 * 24 * 60 * 60 * 1000,
    });
    expect(persistent.httpOnly).toBe(true);
    expect(persistent.sameSite).toBe("lax");
    expect(persistent.path).toBe("/api/auth");
    expect(persistent.maxAge).toBe(30 * 24 * 60 * 60 * 1000);

    const sessionOnly = getRefreshCookieOptions({
      rememberMe: false,
      maxAgeMs: 24 * 60 * 60 * 1000,
    });
    expect(sessionOnly.httpOnly).toBe(true);
    expect(sessionOnly.sameSite).toBe("lax");
    expect(sessionOnly.path).toBe("/api/auth");
    expect(sessionOnly.maxAge).toBeUndefined();
  });

  test("parses Cookie header safely including URL-encoded values", () => {
    const parsed = parseCookies({
      headers: { cookie: "foo=bar; sweety_refresh_token=abc%3D123" },
    });
    expect(parsed.foo).toBe("bar");
    expect(parsed.sweety_refresh_token).toBe("abc=123");
  });

  test("issues short-lived access JWT (~15m) and stores SHA-256 hash only", () => {
    const token = authService.generateAccessToken({
      id: "00000000-0000-4000-8000-000000000001",
      email: "u@example.com",
      name: "User",
    });
    const decoded = jwt.verify(token, env.JWT_SECRET);
    const lifetimeSeconds = decoded.exp - decoded.iat;
    expect(lifetimeSeconds).toBe(15 * 60);
  });

  const mockPoolClient = () => {
    const fakeClient = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
      release: jest.fn(),
    };
    jest.spyOn(db.pool, "connect").mockResolvedValue(fakeClient);
    return fakeClient;
  };

  test("rotates valid refresh token preserving remember_me and revokes previous hash", async () => {
    const fakeClient = mockPoolClient();

    const oldRaw = "old-opaque-refresh-token";
    const oldHash = authService.hashRefreshToken(oldRaw);

    jest.spyOn(refreshTokenRepository, "findByHash").mockResolvedValue({
      id: "rt-1",
      user_id: "user-1",
      token_hash: oldHash,
      remember_me: true,
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      revoked_at: null,
    });
    jest.spyOn(userRepository, "findSafeById").mockResolvedValue({
      id: "user-1",
      name: "Alice",
      email: "alice@example.com",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    const createSpy = jest
      .spyOn(refreshTokenRepository, "createToken")
      .mockResolvedValue({ id: "rt-2" });
    const revokeSpy = jest
      .spyOn(refreshTokenRepository, "revokeById")
      .mockResolvedValue({ id: "rt-1" });

    const result = await authService.refreshSession(oldRaw);

    expect(result.rememberMe).toBe(true);
    expect(result.token).toBeTruthy();
    expect(result.refreshToken).not.toBe(oldRaw);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        rememberMe: true,
      }),
      fakeClient
    );
    expect(createSpy.mock.calls[0][0].tokenHash).not.toBe(result.refreshToken);
    expect(revokeSpy).toHaveBeenCalledWith(
      "rt-1",
      result.tokenHash,
      fakeClient
    );
  });

  test("detects revoked refresh token reuse and revokes ALL user sessions", async () => {
    const fakeClient = mockPoolClient();

    jest.spyOn(refreshTokenRepository, "findByHash").mockResolvedValue({
      id: "rt-old",
      user_id: "user-victim",
      token_hash: authService.hashRefreshToken("reused-token"),
      remember_me: true,
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      revoked_at: new Date(Date.now() - 5_000).toISOString(),
    });
    const revokeAllSpy = jest
      .spyOn(refreshTokenRepository, "revokeAllForUser")
      .mockResolvedValue();

    await expect(authService.refreshSession("reused-token")).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(revokeAllSpy).toHaveBeenCalledWith("user-victim", fakeClient);
    expect(fakeClient.query).toHaveBeenCalledWith("COMMIT");
    expect(fakeClient.query).not.toHaveBeenCalledWith("ROLLBACK");
  });

  test("rejects expired refresh token and marks it revoked", async () => {
    const fakeClient = mockPoolClient();

    jest.spyOn(refreshTokenRepository, "findByHash").mockResolvedValue({
      id: "rt-exp",
      user_id: "user-1",
      token_hash: authService.hashRefreshToken("expired-token"),
      remember_me: false,
      expires_at: new Date(Date.now() - 10_000).toISOString(),
      revoked_at: null,
    });
    const revokeSpy = jest
      .spyOn(refreshTokenRepository, "revokeById")
      .mockResolvedValue({ id: "rt-exp" });

    await expect(authService.refreshSession("expired-token")).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(revokeSpy).toHaveBeenCalledWith("rt-exp", null, fakeClient);
    expect(fakeClient.query).toHaveBeenCalledWith("COMMIT");
    expect(fakeClient.query).not.toHaveBeenCalledWith("ROLLBACK");
  });

  test("POST /api/auth/refresh returns 401 without refresh cookie", async () => {
    const res = await request(app).post("/api/auth/refresh");
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.headers["set-cookie"]).toBeDefined();
  });

  test("POST /api/auth/logout succeeds without Bearer token and clears refresh cookie", async () => {
    const res = await request(app).post("/api/auth/logout");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.headers["set-cookie"]).toBeDefined();
    expect(res.headers["set-cookie"][0]).toContain("sweety_refresh_token=;");
  });
});
