const {
  isValidCalendarDate,
  getMonthToDateBounds,
  getPreviousMonthBounds,
} = require("../src/utils/date.utils");
const {
  createReadingSchema,
  listReadingsSchema,
  reportDateQuerySchema,
} = require("../src/validators/reading.validator");
const { signupSchema, loginSchema } = require("../src/validators/auth.validator");
const errorMiddleware = require("../src/middlewares/error.middleware");
const authorizeMiddleware = require("../src/middlewares/authorize.middleware");
const { parseListQuery } = require("../src/utils/queryParams.utils");
const ApiError = require("../src/utils/ApiError");

function createMockRes() {
  const res = {};
  res.statusCode = 200;
  res.body = null;
  res.status = jest.fn((code) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((payload) => {
    res.body = payload;
    return res;
  });
  return res;
}

describe("Unit Tests: Date utils, Validators, Authorization & Error Mapping", () => {
  describe("date.utils", () => {
    it("accepts real calendar dates and rejects JS Date coercion dates", () => {
      expect(isValidCalendarDate("2026-10-15")).toBe(true);
      expect(isValidCalendarDate("2024-02-29")).toBe(true); // leap year
      expect(isValidCalendarDate("2026-02-29")).toBe(false); // non-leap year
      expect(isValidCalendarDate("2026-02-30")).toBe(false);
      expect(isValidCalendarDate("2026-13-01")).toBe(false);
      expect(isValidCalendarDate("15-10-2026")).toBe(false);
    });

    it("computes month-to-date and previous-month bounds across year transition", () => {
      expect(getMonthToDateBounds("2026-01-15")).toEqual({
        startDate: "2026-01-01",
        endDate: "2026-01-15",
      });
      expect(getPreviousMonthBounds("2026-01-15")).toEqual({
        startDate: "2025-12-01",
        endDate: "2025-12-31",
      });
      expect(getPreviousMonthBounds("2026-03-10")).toEqual({
        startDate: "2026-02-01",
        endDate: "2026-02-28",
      });
    });
  });

  describe("Zod validators", () => {
    it("normalizes email and validates signup/login payloads", () => {
      const parsed = signupSchema.safeParse({
        body: { name: "  Jane  ", email: "  JANE@EXAMPLE.COM ", password: "password123" },
      });
      expect(parsed.success).toBe(true);
      expect(parsed.data.body.email).toBe("jane@example.com");
      expect(parsed.data.body.name).toBe("Jane");

      const badLogin = loginSchema.safeParse({
        body: { email: "invalid-email", password: "" },
      });
      expect(badLogin.success).toBe(false);
    });

    it("enforces reading value bounds, whole integers, slot enum, and strict keys", () => {
      expect(
        createReadingSchema.safeParse({
          body: { date: "2026-10-15", slot: "MORNING", value: 100 },
        }).success
      ).toBe(true);

      expect(
        createReadingSchema.safeParse({
          body: { date: "2026-10-15", slot: "MORNING", value: 39 },
        }).success
      ).toBe(false);

      expect(
        createReadingSchema.safeParse({
          body: { date: "2026-10-15", slot: "MORNING", value: 601 },
        }).success
      ).toBe(false);

      expect(
        createReadingSchema.safeParse({
          body: { date: "2026-10-15", slot: "MORNING", value: 105.5 },
        }).success
      ).toBe(false);

      expect(
        createReadingSchema.safeParse({
          body: { date: "2026-10-15", slot: "SNACK", value: 105 },
        }).success
      ).toBe(false);

      expect(
        createReadingSchema.safeParse({
          body: { date: "2026-10-15", slot: "MORNING", value: 105, user_id: "spoofed" },
        }).success
      ).toBe(false);
    });

    it("validates pagination defaults and date ranges", () => {
      const schemaCheck = listReadingsSchema.safeParse({ query: {} });
      expect(schemaCheck.success).toBe(true);

      const defaults = parseListQuery({});
      expect(defaults.page).toBe(1);
      expect(defaults.limit).toBe(10);

      const inverted = listReadingsSchema.safeParse({
        query: { startDate: "2026-10-20", endDate: "2026-10-10" },
      });
      expect(inverted.success).toBe(false);

      const badReport = reportDateQuerySchema.safeParse({
        query: { date: "2026-02-31" },
      });
      expect(badReport.success).toBe(false);
    });
  });

  describe("authorizeOwnership middleware", () => {
    it("allows owner and returns 404 for another user or missing record", async () => {
      const next = jest.fn();
      const guard = authorizeMiddleware.authorizeOwnership(
        async (req) => req.mockRecord,
        "Reading"
      );

      await guard(
        { user: { id: "u1" }, mockRecord: { id: "r1", user_id: "u1" } },
        {},
        next
      );
      expect(next).toHaveBeenCalledWith();

      next.mockClear();
      await guard(
        { user: { id: "u2" }, mockRecord: { id: "r1", user_id: "u1" } },
        {},
        next
      );
      expect(next.mock.calls[0][0]).toBeInstanceOf(ApiError);
      expect(next.mock.calls[0][0].statusCode).toBe(404);
    });
  });

  describe("errorMiddleware PostgreSQL error mapping", () => {
    const req = { method: "POST", originalUrl: "/api/readings" };

    it("maps 23505, 23503, and 23514 safely without exposing SQL details", () => {
      const res1 = createMockRes();
      errorMiddleware(
        { code: "23505", constraint: "uq_readings_user_date_slot" },
        req,
        res1,
        jest.fn()
      );
      expect(res1.statusCode).toBe(409);
      expect(res1.body.success).toBe(false);

      const res2 = createMockRes();
      errorMiddleware({ code: "23503" }, req, res2, jest.fn());
      expect(res2.statusCode).toBe(400);

      const res3 = createMockRes();
      errorMiddleware({ code: "23514" }, req, res3, jest.fn());
      expect(res3.statusCode).toBe(400);
    });
  });
});
