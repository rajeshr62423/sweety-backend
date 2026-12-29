const { parseListQuery } = require("../utils/queryParams.utils");

/**
 * Reusable middleware that extracts, validates, sanitizes, and defaults
 * list/query parameters (page, limit, count, sort, order, search) onto req.queryOptions.
 *
 * Usage:
 *   router.get("/", parseQueryParams({ allowedSortFields: ["date", "value"] }), handler)
 */
const parseQueryParams = (options = {}) => {
  return (req, res, next) => {
    req.queryOptions = parseListQuery(req.query, options);
    return next();
  };
};

module.exports = { parseQueryParams };
