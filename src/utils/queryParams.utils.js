const { env } = require("../config/environment");

const MAX_SEARCH_LENGTH = 100;
const CONTROL_CHARS_REGEX = /[\u0000-\u001f\u007f]/g;

/**
 * Parses a raw value as a positive integer, returning null when missing or invalid.
 */
function parsePositiveInt(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return null;
  }

  const str = String(rawValue).trim();
  if (!/^\d+$/.test(str)) {
    return null;
  }

  const num = Number.parseInt(str, 10);
  if (!Number.isSafeInteger(num) || num < 1) {
    return null;
  }

  return num;
}

/**
 * Sanitizes a search keyword and trims/caps its length.
 * Wildcards (\, %, _) are escaped separately before SQL LIKE/ILIKE binding.
 */
function sanitizeSearch(rawSearch, maxLength = MAX_SEARCH_LENGTH) {
  if (typeof rawSearch !== "string") {
    return "";
  }

  return rawSearch
    .replace(CONTROL_CHARS_REGEX, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * Escapes PostgreSQL LIKE/ILIKE special characters (%, _, \) so user keywords
 * are matched literally and cannot trigger unintended wildcard scans.
 */
function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, "\\$&");
}

/**
 * Normalizes and validates URL query parameters using safe defaults and allowlists.
 *
 * Supported params:
 *  - page   : positive integer (default: 1)
 *  - limit  : positive integer clamped to maxLimit (default: DEFAULT_PAGE_LIMIT)
 *  - count  : "all" (capped by MAX_COUNT_ALL_LIMIT) OR positive integer overriding limit
 *  - sort   : allowlisted field name (default: endpoint defaultSort)
 *  - order  : "ASC" | "DESC" (default: endpoint defaultOrder)
 *  - search : sanitized keyword string (default: "")
 */
function parseListQuery(rawQuery = {}, options = {}) {
  const {
    allowedSortFields = [],
    defaultSort = allowedSortFields[0] || "created_at",
    defaultOrder = "DESC",
    defaultLimit = env.DEFAULT_PAGE_LIMIT,
    maxLimit = env.MAX_PAGE_LIMIT,
    maxCountAll = env.MAX_COUNT_ALL_LIMIT,
    maxSearchLength = MAX_SEARCH_LENGTH,
  } = options;

  const query = rawQuery && typeof rawQuery === "object" ? rawQuery : {};

  // order: accept only ASC or DESC (case-insensitive)
  const rawOrder =
    typeof query.order === "string" ? query.order.trim().toUpperCase() : "";
  const normalizedDefaultOrder =
    String(defaultOrder).toUpperCase() === "ASC" ? "ASC" : "DESC";
  const order =
    rawOrder === "ASC" || rawOrder === "DESC"
      ? rawOrder
      : normalizedDefaultOrder;

  // sort: enforce strict allowlist match (case-insensitive key comparison)
  const rawSort =
    typeof query.sort === "string" ? query.sort.trim().toLowerCase() : "";
  const allowedSortLookup = new Map(
    allowedSortFields.map((field) => [field.toLowerCase(), field])
  );
  const sort = allowedSortLookup.get(rawSort) || defaultSort;

  // search: sanitize and cap length
  const search = sanitizeSearch(query.search, maxSearchLength);

  // count=all vs numeric count vs limit
  const rawCount =
    typeof query.count === "string" ? query.count.trim().toLowerCase() : "";
  const isCountAll = rawCount === "all";

  let page = parsePositiveInt(query.page) || 1;
  let limit = parsePositiveInt(query.limit) || defaultLimit;
  let fetchAll = false;

  if (isCountAll) {
    fetchAll = true;
    page = 1;
    limit = maxCountAll;
  } else {
    const parsedCount = parsePositiveInt(query.count);
    if (parsedCount !== null) {
      limit = Math.min(parsedCount, maxLimit);
    } else {
      limit = Math.min(limit, maxLimit);
    }
  }

  const offset = fetchAll ? 0 : (page - 1) * limit;

  return {
    page,
    limit,
    offset,
    fetchAll,
    maxCountAll,
    sort,
    order,
    search,
    // Preserve escaped pattern ready for parameterized ILIKE binding
    searchPattern: search ? `%${escapeLikePattern(search)}%` : null,
  };
}

/**
 * Builds the standardized pagination metadata object returned by list APIs.
 */
function buildPaginationMeta({
  totalRecords,
  currentPage,
  perPage,
  fetchAll = false,
  maxCountAll = env.MAX_COUNT_ALL_LIMIT,
}) {
  const safeTotal = Math.max(0, Number(totalRecords) || 0);

  if (fetchAll) {
    const effectiveLimit = Math.max(1, Number(perPage) || maxCountAll);
    const returnedPerPage =
      safeTotal === 0 ? effectiveLimit : Math.min(safeTotal, effectiveLimit);
    const totalPages =
      safeTotal === 0 ? 1 : Math.ceil(safeTotal / effectiveLimit);

    return {
      total_records: safeTotal,
      current_page: 1,
      per_page: returnedPerPage,
      total_pages: totalPages,
    };
  }

  const safePerPage = Math.max(1, Number(perPage) || env.DEFAULT_PAGE_LIMIT);
  const safeCurrentPage = Math.max(1, Number(currentPage) || 1);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePerPage));

  return {
    total_records: safeTotal,
    current_page: safeCurrentPage,
    per_page: safePerPage,
    total_pages: totalPages,
  };
}

module.exports = {
  parsePositiveInt,
  sanitizeSearch,
  escapeLikePattern,
  parseListQuery,
  buildPaginationMeta,
};
