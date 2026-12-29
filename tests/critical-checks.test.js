const express = require("express");
const request = require("supertest");
const jwt = require("jsonwebtoken");
const db = require("../src/config/database");
const { env } = require("../src/config/environment");
const readingRepository = require("../src/repositories/reading.repository");
const reportRepository = require("../src/repositories/report.repository");
const readingService = require("../src/services/reading.service");
const reportService = require("../src/services/report.service");
const readingRoutes = require("../src/routes/reading.routes");
const reportRoutes = require("../src/routes/report.routes");
const errorMiddleware = require("../src/middlewares/error.middleware");
const {
  getMonthToDateBounds,
  getPreviousMonthBounds,
} = require("../src/utils/date.utils");

function signToken(id, email, name) {
  return jwt.sign({ sub: id, email, name }, env.JWT_SECRET, {
    expiresIn: "15m",
  });
}

function buildIsolatedApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/readings", readingRoutes);
  app.use("/api/reports", reportRoutes);
  app.use(errorMiddleware);
  return app;
}

describe("Critical Engineering Checks (No External DB Required)", () => {
  const userA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const userB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const readingIdA = "11111111-1111-4111-8111-111111111111";

  describe("1. Concurrency & Transaction Locking", () => {
    it("acquires transaction-scoped advisory lock and serializes simultaneous duplicate/5th creates", async () => {
      const store = [];
      let lockQueue = Promise.resolve();
      const acquiredLocks = [];

      const txEvents = [];
      jest.spyOn(db.pool, "connect").mockImplementation(async () => ({
        query: async (sql) => {
          txEvents.push(sql);
          return { rows: [] };
        },
        release: jest.fn(),
      }));

      jest
        .spyOn(readingRepository, "acquireDailyLock")
        .mockImplementation(async (client, userId, date) => {
          // Simulate PostgreSQL pg_advisory_xact_lock serializing writers for same (userId, date)
          const prev = lockQueue;
          let release;
          lockQueue = new Promise((resolve) => {
            release = resolve;
          });
          await prev;
          acquiredLocks.push({ userId, date });
          client._releaseLock = release;
        });

      jest
        .spyOn(readingRepository, "findByDateAndSlot")
        .mockImplementation(async (client, userId, date, slot) => {
          const hit =
            store.find(
              (r) => r.user_id === userId && r.date === date && r.slot === slot
            ) || null;
          if (hit && client._releaseLock) {
            const done = client._releaseLock;
            client._releaseLock = null;
            done();
          }
          return hit;
        });

      jest
        .spyOn(readingRepository, "countReadingsForDate")
        .mockImplementation(async (client, userId, date) => {
          const count = store.filter(
            (r) => r.user_id === userId && r.date === date
          ).length;
          if (count >= 4 && client._releaseLock) {
            const done = client._releaseLock;
            client._releaseLock = null;
            done();
          }
          return count;
        });

      jest
        .spyOn(readingRepository, "createReading")
        .mockImplementation(async (client, { userId, date, slot, value }) => {
          const row = {
            id: `id-${store.length + 1}`,
            user_id: userId,
            date,
            slot,
            value,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          store.push(row);
          if (client._releaseLock) {
            const done = client._releaseLock;
            client._releaseLock = null;
            done();
          }
          return row;
        });

      const slots = [
        "MORNING",
        "AFTER_BREAKFAST",
        "AFTER_LUNCH",
        "AFTER_DINNER",
        "MORNING",
      ];

      const settled = await Promise.allSettled(
        slots.map((slot, i) =>
          readingService.createReading(userA, {
            date: "2026-10-15",
            slot,
            value: 90 + i * 10,
          })
        )
      );

      const fulfilled = settled.filter((s) => s.status === "fulfilled");
      const rejected = settled.filter((s) => s.status === "rejected");

      expect(fulfilled).toHaveLength(4);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason.statusCode).toBe(409);
      expect(store).toHaveLength(4);
      expect(acquiredLocks).toHaveLength(5);
      // Real withTransaction committed 4 transactions and rolled back 1
      expect(txEvents.filter((s) => s === "COMMIT")).toHaveLength(4);
      expect(txEvents.filter((s) => s === "ROLLBACK")).toHaveLength(1);
    });

    it("locks existing reading FOR UPDATE and acquires multi-date advisory locks in sorted order", async () => {
      const lockOrder = [];
      const txEvents = [];

      jest.spyOn(db.pool, "connect").mockImplementation(async () => ({
        query: async (sql) => {
          txEvents.push(sql);
          return { rows: [] };
        },
        release: jest.fn(),
      }));

      const findSpy = jest
        .spyOn(readingRepository, "findByIdForUser")
        .mockResolvedValueOnce({
          id: readingIdA,
          user_id: userA,
          date: "2026-10-20",
          slot: "MORNING",
          value: 95,
        });

      jest
        .spyOn(readingRepository, "acquireDailyLock")
        .mockImplementation(async (_c, _u, date) => {
          lockOrder.push(date);
        });

      jest
        .spyOn(readingRepository, "findByDateAndSlot")
        .mockResolvedValueOnce(null);
      jest
        .spyOn(readingRepository, "countReadingsForDate")
        .mockResolvedValueOnce(1);
      jest.spyOn(readingRepository, "updateReading").mockResolvedValueOnce({
        id: readingIdA,
        date: "2026-10-10",
        slot: "AFTER_LUNCH",
        value: 120,
      });

      await readingService.updateReading(userA, readingIdA, {
        date: "2026-10-10",
        slot: "AFTER_LUNCH",
        value: 120,
      });

      // Must row-lock with FOR UPDATE to prevent stale date lock bugs
      expect(findSpy).toHaveBeenCalledWith(
        readingIdA,
        userA,
        expect.any(Object),
        { forUpdate: true }
      );
      // Sorted lock order eliminates AB/BA deadlocks when swapping dates
      expect(lockOrder).toEqual(["2026-10-10", "2026-10-20"]);
    });
  });

  describe("2. Report Date Boundaries, Rounding & Empty States", () => {
    it("computes accurate inclusive month-to-date and previous-month bounds", () => {
      expect(getMonthToDateBounds("2026-10-01")).toEqual({
        startDate: "2026-10-01",
        endDate: "2026-10-01",
      });
      expect(getMonthToDateBounds("2026-10-31")).toEqual({
        startDate: "2026-10-01",
        endDate: "2026-10-31",
      });
      expect(getPreviousMonthBounds("2026-01-31")).toEqual({
        startDate: "2025-12-01",
        endDate: "2025-12-31",
      });
      expect(getPreviousMonthBounds("2024-03-31")).toEqual({
        startDate: "2024-02-01",
        endDate: "2024-02-29",
      });
      expect(getPreviousMonthBounds("2026-03-31")).toEqual({
        startDate: "2026-02-01",
        endDate: "2026-02-28",
      });
    });

    it("returns null statistics and count 0 for empty daily, MTD, and previous-month reports", async () => {
      jest.spyOn(reportRepository, "getRangeStats").mockResolvedValue({
        highest: null,
        lowest: null,
        average: null,
        count: 0,
      });
      jest
        .spyOn(reportRepository, "getDailyDetails")
        .mockResolvedValue({ rows: [], total: 0 });

      const daily = await reportService.getDailyReport(userA, "2026-10-15");
      const mtd = await reportService.getMonthToDateReport(userA, "2026-10-15");
      const prev = await reportService.getPreviousMonthReport(
        userA,
        "2026-10-15"
      );

      expect(daily.data).toMatchObject({
        startDate: "2026-10-15",
        endDate: "2026-10-15",
        highest: null,
        lowest: null,
        average: null,
        count: 0,
        readings: [],
      });
      expect(daily.pagination).toEqual({
        total_records: 0,
        current_page: 1,
        per_page: 10,
        total_pages: 1,
      });
      expect(mtd).toEqual({
        startDate: "2026-10-01",
        endDate: "2026-10-15",
        highest: null,
        lowest: null,
        average: null,
        count: 0,
      });
      expect(prev).toEqual({
        startDate: "2026-09-01",
        endDate: "2026-09-30",
        highest: null,
        lowest: null,
        average: null,
        count: 0,
      });
    });

    it("uses SQL ROUND(AVG(value)::numeric, 1) and scopes reports strictly by userId", async () => {
      const querySpy = jest.spyOn(db.pool, "query").mockResolvedValueOnce({
        rows: [{ highest: 145, lowest: 95, average: 113.3, count: 3 }],
      });

      const stats = await reportRepository.getRangeStats(
        userA,
        "2026-10-01",
        "2026-10-15"
      );

      expect(querySpy.mock.calls[0][0]).toContain(
        "ROUND(AVG(value)::numeric, 1)"
      );
      expect(querySpy.mock.calls[0][0]).toContain("WHERE user_id = $1");
      expect(querySpy.mock.calls[0][1]).toEqual([
        userA,
        "2026-10-01",
        "2026-10-15",
      ]);
      expect(stats).toEqual({
        highest: 145,
        lowest: 95,
        average: 113.3,
        count: 3,
      });
    });
  });

  describe("3. Two-Account Data Isolation (IDOR Protection)", () => {
    it("blocks User B from reading, updating, or deleting User A's record by ID", async () => {
      const app = buildIsolatedApp();
      const tokenA = signToken(userA, "alice@example.com", "Alice");
      const tokenB = signToken(userB, "bob@example.com", "Bob");

      jest
        .spyOn(readingRepository, "findOwnerById")
        .mockResolvedValue({ id: readingIdA, user_id: userA });
      const getSpy = jest
        .spyOn(readingRepository, "findByIdForUser")
        .mockResolvedValue({
          id: readingIdA,
          user_id: userA,
          date: "2026-10-15",
          slot: "MORNING",
          value: 98,
        });
      const delSpy = jest.spyOn(readingRepository, "deleteReading");
      const updSpy = jest.spyOn(readingRepository, "updateReading");

      // User B tries GET / PUT / DELETE using User A's reading ID
      const bGet = await request(app)
        .get(`/api/readings/${readingIdA}`)
        .set("Authorization", `Bearer ${tokenB}`);
      const bPut = await request(app)
        .put(`/api/readings/${readingIdA}`)
        .set("Authorization", `Bearer ${tokenB}`)
        .send({ date: "2026-10-15", slot: "MORNING", value: 200 });
      const bDel = await request(app)
        .delete(`/api/readings/${readingIdA}`)
        .set("Authorization", `Bearer ${tokenB}`);

      expect(bGet.status).toBe(404);
      expect(bPut.status).toBe(404);
      expect(bDel.status).toBe(404);
      expect(getSpy).not.toHaveBeenCalled();
      expect(updSpy).not.toHaveBeenCalled();
      expect(delSpy).not.toHaveBeenCalled();

      // User A can access their own reading cleanly
      const aGet = await request(app)
        .get(`/api/readings/${readingIdA}`)
        .set("Authorization", `Bearer ${tokenA}`);
      expect(aGet.status).toBe(200);
      expect(aGet.body.data.value).toBe(98);
    });

    it("ignores spoofed user_id query param on reports and always uses req.user.id", async () => {
      const app = buildIsolatedApp();
      const tokenB = signToken(userB, "bob@example.com", "Bob");

      const statsSpy = jest
        .spyOn(reportRepository, "getRangeStats")
        .mockResolvedValue({
          highest: null,
          lowest: null,
          average: null,
          count: 0,
        });
      jest
        .spyOn(reportRepository, "getDailyDetails")
        .mockResolvedValue({ rows: [], total: 0 });

      const res = await request(app)
        .get(`/api/reports/daily?date=2026-10-15&user_id=${userA}`)
        .set("Authorization", `Bearer ${tokenB}`);

      expect(res.status).toBe(200);
      expect(statsSpy).toHaveBeenCalledWith(userB, "2026-10-15", "2026-10-15");
    });
  });
});
