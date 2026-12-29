const readingService = require("../services/reading.service");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/ApiResponse");

const createReading = asyncHandler(async (req, res) => {
  const reading = await readingService.createReading(
    req.user.id,
    req.validated.body
  );

  return sendSuccess(res, 201, {
    message: "Reading saved successfully.",
    data: reading,
  });
});

const getReadings = asyncHandler(async (req, res) => {
  const result = await readingService.getReadings(
    req.user.id,
    req.validated.query,
    req.queryOptions
  );

  return sendSuccess(res, 200, {
    data: result.data,
    pagination: result.pagination,
  });
});

const getReadingById = asyncHandler(async (req, res) => {
  const reading = await readingService.getReadingById(
    req.user.id,
    req.validated.params.id
  );

  return sendSuccess(res, 200, {
    data: reading,
  });
});

const updateReading = asyncHandler(async (req, res) => {
  const reading = await readingService.updateReading(
    req.user.id,
    req.validated.params.id,
    req.validated.body
  );

  return sendSuccess(res, 200, {
    message: "Reading updated successfully.",
    data: reading,
  });
});

const deleteReading = asyncHandler(async (req, res) => {
  const deleted = await readingService.deleteReading(
    req.user.id,
    req.validated.params.id
  );

  return sendSuccess(res, 200, {
    message: "Reading deleted successfully.",
    data: deleted,
  });
});

module.exports = {
  createReading,
  getReadings,
  getReadingById,
  updateReading,
  deleteReading,
};
