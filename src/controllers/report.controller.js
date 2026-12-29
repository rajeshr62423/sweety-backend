const reportService = require("../services/report.service");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/ApiResponse");

const getDailyReport = asyncHandler(async (req, res) => {
  const result = await reportService.getDailyReport(
    req.user.id,
    req.validated.query.date,
    req.queryOptions
  );

  return sendSuccess(res, 200, {
    data: result.data,
    pagination: result.pagination,
  });
});

const getMonthToDateReport = asyncHandler(async (req, res) => {
  const report = await reportService.getMonthToDateReport(
    req.user.id,
    req.validated.query.date
  );

  return sendSuccess(res, 200, { data: report });
});

const getPreviousMonthReport = asyncHandler(async (req, res) => {
  const report = await reportService.getPreviousMonthReport(
    req.user.id,
    req.validated.query.date
  );

  return sendSuccess(res, 200, { data: report });
});

module.exports = {
  getDailyReport,
  getMonthToDateReport,
  getPreviousMonthReport,
};
