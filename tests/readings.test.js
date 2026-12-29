const request = require("supertest");
const app = require("../src/app");
const { getTodayInTimezone } = require("../src/utils/date.utils");
const {
  canConnectToTestDb,
  closePool,
  resetTestDatabase,
  setupTestDatabase,
} = require("./helpers/testDb");

let dbReady = false;

async function signupAndGetToken(email, name = "Test User") {
  const res = await request(app).post("/api/auth/signup").send({
    name,
    email,
    password: "Password123!",
  });
  return res.body.data.token;
}

function getFutureDateISO() {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + 2);
  return dt.toISOString().slice(0, 10);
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

describe("Readings API (/api/readings)", () => {
  const today = getTodayInTimezone("UTC");

  itWithDb("creates a valid reading and lists it with pagination", async () => {
    const token = await signupAndGetToken("reader@example.com");

    const createRes = await request(app)
      .post("/api/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ date: today, slot: "MORNING", value: 95 });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.value).toBe(95);
    expect(createRes.body.data.slot).toBe("MORNING");

    const listRes = await request(app)
      .get("/api/readings?page=1&limit=10")
      .set("Authorization", `Bearer ${token}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.pagination).toEqual({
      total_records: 1,
      current_page: 1,
      per_page: 10,
      total_pages: 1,
    });
  });

  itWithDb("rejects missing, decimal, out-of-range values and future dates", async () => {
    const token = await signupAndGetToken("validate@example.com");

    const invalidPayloads = [
      { date: today, slot: "MORNING" },
      { date: today, slot: "MORNING", value: 95.5 },
      { date: today, slot: "MORNING", value: 39 },
      { date: today, slot: "MORNING", value: 601 },
      { date: getFutureDateISO(), slot: "MORNING", value: 110 },
      { date: "2026-02-30", slot: "MORNING", value: 110 },
    ];

    for (const payload of invalidPayloads) {
      const res = await request(app)
        .post("/api/readings")
        .set("Authorization", `Bearer ${token}`)
        .send(payload);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    }
  });

  itWithDb("rejects duplicate slot on the same day with 409", async () => {
    const token = await signupAndGetToken("dup@example.com");

    const first = await request(app)
      .post("/api/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ date: today, slot: "AFTER_LUNCH", value: 132 });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post("/api/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ date: today, slot: "AFTER_LUNCH", value: 140 });
    expect(dup.status).toBe(409);
  });

  itWithDb("rejects simultaneous duplicate slot creation with exactly one 201 and one 409", async () => {
    const token = await signupAndGetToken("dup-race@example.com");

    const results = await Promise.all([
      request(app)
        .post("/api/readings")
        .set("Authorization", `Bearer ${token}`)
        .send({ date: today, slot: "AFTER_LUNCH", value: 132 }),
      request(app)
        .post("/api/readings")
        .set("Authorization", `Bearer ${token}`)
        .send({ date: today, slot: "AFTER_LUNCH", value: 140 }),
    ]);

    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);

    const listRes = await request(app)
      .get(`/api/readings?date=${today}`)
      .set("Authorization", `Bearer ${token}`);
    expect(listRes.body.pagination.total_records).toBe(1);
  });

  itWithDb("enforces max 4 readings per day safely under a simultaneous 5-request burst", async () => {
    const token = await signupAndGetToken("concurrent@example.com");
    const slots = [
      "MORNING",
      "AFTER_BREAKFAST",
      "AFTER_LUNCH",
      "AFTER_DINNER",
      "MORNING",
    ];

    const responses = await Promise.all(
      slots.map((slot, idx) =>
        request(app)
          .post("/api/readings")
          .set("Authorization", `Bearer ${token}`)
          .send({ date: today, slot, value: 90 + idx * 10 })
      )
    );

    const createdCount = responses.filter((res) => res.status === 201).length;
    const conflictCount = responses.filter((res) => res.status === 409).length;
    expect(createdCount).toBe(4);
    expect(conflictCount).toBe(1);

    const listRes = await request(app)
      .get(`/api/readings?date=${today}`)
      .set("Authorization", `Bearer ${token}`);
    expect(listRes.body.pagination.total_records).toBe(4);
  });

  itWithDb("updates and deletes an owned reading", async () => {
    const token = await signupAndGetToken("crud@example.com");

    const created = await request(app)
      .post("/api/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ date: today, slot: "MORNING", value: 100 });
    const id = created.body.data.id;

    const updated = await request(app)
      .put(`/api/readings/${id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ date: today, slot: "AFTER_BREAKFAST", value: 125 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.slot).toBe("AFTER_BREAKFAST");
    expect(updated.body.data.value).toBe(125);

    const deleted = await request(app)
      .delete(`/api/readings/${id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(deleted.status).toBe(200);

    const fetchDeleted = await request(app)
      .get(`/api/readings/${id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(fetchDeleted.status).toBe(404);
  });

  itWithDb("prevents one user from viewing, editing, or deleting another user's reading", async () => {
    const aliceToken = await signupAndGetToken("alice@example.com", "Alice");
    const bobToken = await signupAndGetToken("bob@example.com", "Bob");

    const created = await request(app)
      .post("/api/readings")
      .set("Authorization", `Bearer ${aliceToken}`)
      .send({ date: today, slot: "MORNING", value: 98 });
    const aliceReadingId = created.body.data.id;

    const bobRead = await request(app)
      .get(`/api/readings/${aliceReadingId}`)
      .set("Authorization", `Bearer ${bobToken}`);
    expect(bobRead.status).toBe(404);

    const bobUpdate = await request(app)
      .put(`/api/readings/${aliceReadingId}`)
      .set("Authorization", `Bearer ${bobToken}`)
      .send({ date: today, slot: "MORNING", value: 150 });
    expect(bobUpdate.status).toBe(404);

    const bobDelete = await request(app)
      .delete(`/api/readings/${aliceReadingId}`)
      .set("Authorization", `Bearer ${bobToken}`);
    expect(bobDelete.status).toBe(404);

    // Bob's list must never include Alice's records
    const bobList = await request(app)
      .get("/api/readings")
      .set("Authorization", `Bearer ${bobToken}`);
    expect(bobList.status).toBe(200);
    expect(bobList.body.data).toEqual([]);
    expect(bobList.body.pagination.total_records).toBe(0);

    // Alice's reading must remain completely intact
    const aliceRead = await request(app)
      .get(`/api/readings/${aliceReadingId}`)
      .set("Authorization", `Bearer ${aliceToken}`);
    expect(aliceRead.status).toBe(200);
    expect(aliceRead.body.data.value).toBe(98);
  });
});
