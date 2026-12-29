const reportRepository = require("../repositories/report.repository");
const { READING_SORT_FIELDS } = require("../repositories/reading.repository");
const {
  getMonthToDateBounds,
  getPreviousMonthBounds,
} = require("../utils/date.utils");
const {
  buildPaginationMeta,
  parseListQuery,
} = require("../utils/queryParams.utils");

const getDailyReport = async (userId, date, queryOptions = null) => {
  const opts =
    queryOptions ||
    parseListQuery({}, {
      allowedSortFields: READING_SORT_FIELDS,
      defaultSort: "slot",
      defaultOrder: "ASC",
    });

  // Stats always summarize the full day's readings; search/sort/pagination
  // apply only to the daily details list so aggregates stay accurate.
  const [stats, detailsResult] = await Promise.all([
    reportRepository.getRangeStats(userId, date, date),
    reportRepository.getDailyDetails(userId, date, {
      sort: opts.sort,
      order: opts.order,
      searchPattern: opts.searchPattern,
      limit: opts.limit,
      offset: opts.offset,
    }),
  ]);

  const pagination = buildPaginationMeta({
    totalRecords: detailsResult.total,
    currentPage: opts.page,
    perPage: opts.limit,
    fetchAll: opts.fetchAll,
    maxCountAll: opts.maxCountAll,
  });

  return {
    data: {
      startDate: date,
      endDate: date,
      highest: stats.highest,
      lowest: stats.lowest,
      average: stats.average,
      count: stats.count,
      readings: detailsResult.rows,
    },
    pagination,
  };
};

const getMonthToDateReport = async (userId, date) => {
  const { startDate, endDate } = getMonthToDateBounds(date);
  const stats = await reportRepository.getRangeStats(userId, startDate, endDate);

  return {
    startDate,
    endDate,
    highest: stats.highest,
    lowest: stats.lowest,
    average: stats.average,
    count: stats.count,
  };
};

const getPreviousMonthReport = async (userId, date) => {
  const { startDate, endDate } = getPreviousMonthBounds(date);
  const stats = await reportRepository.getRangeStats(userId, startDate, endDate);

  return {
    startDate,
    endDate,
    highest: stats.highest,
    lowest: stats.lowest,
    average: stats.average,
    count: stats.count,
  };
};

module.exports = {
  getDailyReport,
  getMonthToDateReport,
  getPreviousMonthReport,
};
