const {
  buildPaginationMeta,
  escapeLikePattern,
  parseListQuery,
  sanitizeSearch,
} = require("../src/utils/queryParams.utils");
const { parseQueryParams } = require("../src/middlewares/queryParams.middleware");
const {
  READING_SORT_FIELDS,
  buildSearchCondition,
  resolveOrderByClause,
} = require("../src/repositories/reading.repository");
const readingService = require("../src/services/reading.service");
const readingRepository = require("../src/repositories/reading.repository");

describe("Server-side Query Parameter Handling", () => {
  describe("parseListQuery", () => {
    it("applies safe defaults when parameters are missing or invalid", () => {
      const result = parseListQuery(
        {
          page: "-5",
          limit: "not-a-number",
          sort: "password_hash; DROP TABLE users;--",
          order: "SIDEWAYS",
        },
        {
          allowedSortFields: READING_SORT_FIELDS,
          defaultSort: "date",
          defaultOrder: "DESC",
          defaultLimit: 10,
          maxLimit: 100,
        }
      );

      expect(result.page).toBe(1);
      expect(result.limit).toBe(10);
      expect(result.offset).toBe(0);
      expect(result.fetchAll).toBe(false);
      expect(result.sort).toBe("date");
      expect(result.order).toBe("DESC");
      expect(result.search).toBe("");
      expect(result.searchPattern).toBeNull();
    });

    it("parses valid pagination, sort, order, and search parameters", () => {
      const result = parseListQuery(
        {
          page: "3",
          limit: "25",
          sort: "VALUE",
          order: "asc",
          search: "  lunch\u0000 ",
        },
        {
          allowedSortFields: READING_SORT_FIELDS,
          defaultSort: "date",
          defaultOrder: "DESC",
        }
      );

      expect(result.page).toBe(3);
      expect(result.limit).toBe(25);
      expect(result.offset).toBe(50);
      expect(result.sort).toBe("value");
      expect(result.order).toBe("ASC");
      expect(result.search).toBe("lunch");
      expect(result.searchPattern).toBe("%lunch%");
    });

    it("clamps limit and numeric count to configured maxLimit", () => {
      const overLimit = parseListQuery(
        { page: "2", limit: "9999" },
        { maxLimit: 50 }
      );
      expect(overLimit.limit).toBe(50);
      expect(overLimit.offset).toBe(50);

      const numericCount = parseListQuery(
        { page: "1", count: "200" },
        { maxLimit: 75 }
      );
      expect(numericCount.limit).toBe(75);
      expect(numericCount.fetchAll).toBe(false);
    });

    it("handles count=all safely with MAX_COUNT_ALL_LIMIT", () => {
      const result = parseListQuery(
        { page: "4", sort: "value", order: "asc", count: "ALL" },
        {
          allowedSortFields: READING_SORT_FIELDS,
          defaultSort: "date",
          maxCountAll: 500,
        }
      );

      expect(result.fetchAll).toBe(true);
      expect(result.page).toBe(1);
      expect(result.offset).toBe(0);
      expect(result.limit).toBe(500);
      expect(result.sort).toBe("value");
      expect(result.order).toBe("ASC");
    });

    it("escapes LIKE wildcards and caps search length", () => {
      expect(escapeLikePattern("100%_test\\ok")).toBe("100\\%\\_test\\\\ok");
      expect(sanitizeSearch("a".repeat(250), 100)).toHaveLength(100);
    });
  });

  describe("buildPaginationMeta", () => {
    it("returns standardized snake_case pagination metadata", () => {
      expect(
        buildPaginationMeta({
          totalRecords: 25,
          currentPage: 2,
          perPage: 10,
          fetchAll: false,
        })
      ).toEqual({
        total_records: 25,
        current_page: 2,
        per_page: 10,
        total_pages: 3,
      });
    });

    it("returns accurate metadata for count=all within and above safety cap", () => {
      expect(
        buildPaginationMeta({
          totalRecords: 42,
          currentPage: 1,
          perPage: 1000,
          fetchAll: true,
          maxCountAll: 1000,
        })
      ).toEqual({
        total_records: 42,
        current_page: 1,
        per_page: 42,
        total_pages: 1,
      });

      expect(
        buildPaginationMeta({
          totalRecords: 1200,
          currentPage: 1,
          perPage: 500,
          fetchAll: true,
          maxCountAll: 500,
        })
      ).toEqual({
        total_records: 1200,
        current_page: 1,
        per_page: 500,
        total_pages: 3,
      });
    });
  });

  describe("SQL safety helpers & middleware", () => {
    it("maps sort fields exclusively through allowlist and blocks injection", () => {
      const injected = resolveOrderByClause(
        "value; DROP TABLE readings;--",
        "DESC"
      );
      expect(injected).not.toMatch(/DROP TABLE/i);
      expect(injected).toMatch(/^reading_date DESC/);

      const byValue = resolveOrderByClause("value", "ASC");
      expect(byValue).toMatch(/^value ASC,/);
    });

    it("builds parameterized ILIKE search condition with ESCAPE clause", () => {
      const cond = buildSearchCondition("%lunch%", 3);
      expect(cond.sql).toContain("ILIKE $3 ESCAPE '\\'");
      expect(cond.param).toBe("%lunch%");
    });

    it("attaches req.queryOptions via parseQueryParams middleware", () => {
      const middleware = parseQueryParams({
        allowedSortFields: READING_SORT_FIELDS,
        defaultSort: "date",
        defaultOrder: "DESC",
      });

      const req = {
        query: { page: "2", sort: "value", order: "asc", count: "5", search: "morning" },
      };
      const next = jest.fn();

      middleware(req, {}, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(req.queryOptions).toMatchObject({
        page: 2,
        limit: 5,
        offset: 5,
        sort: "value",
        order: "ASC",
        search: "morning",
        searchPattern: "%morning%",
      });
    });

    it("passes normalized queryOptions through readingService.getReadings and returns structured pagination", async () => {
      const spy = jest
        .spyOn(readingRepository, "findReadingsByUser")
        .mockResolvedValueOnce({
          rows: [
            {
              id: "r1",
              date: "2026-10-15",
              slot: "AFTER_LUNCH",
              value: 132,
              created_at: "2026-10-15T12:00:00Z",
              updated_at: "2026-10-15T12:00:00Z",
            },
          ],
          total: 25,
        });

      const result = await readingService.getReadings(
        "user-1",
        { slot: "AFTER_LUNCH" },
        parseListQuery(
          { page: "1", sort: "value", order: "asc", count: "all", search: "lunch" },
          { allowedSortFields: READING_SORT_FIELDS, defaultSort: "date" }
        )
      );

      expect(spy).toHaveBeenCalledWith("user-1", {
        date: undefined,
        startDate: undefined,
        endDate: undefined,
        slot: "AFTER_LUNCH",
        sort: "value",
        order: "ASC",
        searchPattern: "%lunch%",
        limit: 1000,
        offset: 0,
      });

      expect(result.pagination).toEqual({
        total_records: 25,
        current_page: 1,
        per_page: 25,
        total_pages: 1,
      });
    });
  });
});
