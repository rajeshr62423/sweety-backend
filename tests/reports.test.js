const request = require("supertest");
const app = require("../src/app");
const {
  canConnectToTestDb,
  closePool,
  resetTestDatabase,
  setupTestDatabase,
} = require("./helpers/testDb");

let dbReady = false;

async function signupAndGetToken(email) {
  const res = await request(app).post("/api/auth/signup").send({
    name: "Report User",
    email,
    password: "Password123!",
  });
  return res.body.data.token;
}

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

describe("Reports API (/api/reports)", () => {
  itWithDb("calculates daily, month-to-date, and previous month stats with user isolation", async () => {
    const aliceToken = await signupAndGetToken("alice-rep@example.com");
    const bobToken = await signupAndGetToken("bob-rep@example.com");

    const seed = [
      { date: "2026-09-10", slot: "MORNING", value: 90 },
      { date: "2026-09-20", slot: "AFTER_LUNCH", value: 130 },
      { date: "2026-10-05", slot: "MORNING", value: 95 },
      { date: "2026-10-15", slot: "MORNING", value: 100 },
      { date: "2026-10-15", slot: "AFTER_DINNER", value: 145 },
    ];

    for (const item of seed) {
      await request(app)
        .post("/api/readings")
        .set("Authorization", `Bearer ${aliceToken}`)
        .send(item);
    }

    // Bob's reading must never affect Alice's stats
    await request(app)
      .post("/api/readings")
      .set("Authorization", `Bearer ${bobToken}`)
      .send({ date: "2026-10-15", slot: "MORNING", value: 300 });

    const daily = await request(app)
      .get("/api/reports/daily?date=2026-10-15")
      .set("Authorization", `Bearer ${aliceToken}`);
    expect(daily.status).toBe(200);
    expect(daily.body.data.highest).toBe(145);
    expect(daily.body.data.lowest).toBe(100);
    expect(daily.body.data.average).toBe(122.5);
    expect(daily.body.data.count).toBe(2);
    expect(daily.body.data.readings).toHaveLength(2);

    const mtd = await request(app)
      .get("/api/reports/month-to-date?date=2026-10-15")
      .set("Authorization", `Bearer ${aliceToken}`);
    expect(mtd.status).toBe(200);
    expect(mtd.body.data.highest).toBe(145);
    expect(mtd.body.data.lowest).toBe(95);
    expect(mtd.body.data.average).toBe(113.3);
    expect(mtd.body.data.count).toBe(3);

    const prev = await request(app)
      .get("/api/reports/monthly?date=2026-10-15")
      .set("Authorization", `Bearer ${aliceToken}`);
    expect(prev.status).toBe(200);
    expect(prev.body.data.highest).toBe(130);
    expect(prev.body.data.lowest).toBe(90);
    expect(prev.body.data.average).toBe(110);
    expect(prev.body.data.count).toBe(2);
  });

  itWithDb("returns count 0 and null stats for empty reports", async () => {
    const token = await signupAndGetToken("empty-rep@example.com");

    const res = await request(app)
      .get("/api/reports/daily?date=2026-01-15")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.highest).toBeNull();
    expect(res.body.data.lowest).toBeNull();
    expect(res.body.data.average).toBeNull();
    expect(res.body.data.count).toBe(0);
    expect(res.body.data.readings).toEqual([]);
  });

  itWithDb("handles year transition and leap-year previous-month boundaries accurately", async () => {
    const token = await signupAndGetToken("bounds-rep@example.com");

    const fixtures = [
      { date: "2025-11-30", slot: "MORNING", value: 250 }, // excluded from Dec 2025
      { date: "2025-12-01", slot: "MORNING", value: 100 }, // included
      { date: "2025-12-31", slot: "AFTER_DINNER", value: 131 }, // included
      { date: "2026-01-01", slot: "MORNING", value: 99 }, // excluded from Dec 2025
      { date: "2024-02-29", slot: "MORNING", value: 112 }, // leap day
    ];

    for (const item of fixtures) {
      await request(app)
        .post("/api/readings")
        .set("Authorization", `Bearer ${token}`)
        .send(item);
    }

    const decReport = await request(app)
      .get("/api/reports/monthly?date=2026-01-31")
      .set("Authorization", `Bearer ${token}`);
    expect(decReport.status).toBe(200);
    expect(decReport.body.data.startDate).toBe("2025-12-01");
    expect(decReport.body.data.endDate).toBe("2025-12-31");
    expect(decReport.body.data.count).toBe(2);
    expect(decReport.body.data.average).toBe(115.5);

    const leapFeb = await request(app)
      .get("/api/reports/monthly?date=2024-03-31")
      .set("Authorization", `Bearer ${token}`);
    expect(leapFeb.status).toBe(200);
    expect(leapFeb.body.data.startDate).toBe("2024-02-01");
    expect(leapFeb.body.data.endDate).toBe("2024-02-29");
    expect(leapFeb.body.data.count).toBe(1);
    expect(leapFeb.body.data.average).toBe(112);
  });
});
