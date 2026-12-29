const { env } = require("../config/environment");
const ApiError = require("../utils/ApiError");
const { sendError } = require("../utils/ApiResponse");

function mapPostgresError(err) {
  switch (err.code) {
    case "23505": {
      if (err.constraint && err.constraint.includes("email")) {
        return ApiError.conflict("An account with this email already exists.", [
          { field: "email", message: "An account with this email already exists." },
        ]);
      }
      if (err.constraint && err.constraint.includes("user_date_slot")) {
        return ApiError.conflict(
          "A reading already exists for this date and slot.",
          [{ field: "slot", message: "A reading already exists for this date and slot." }]
        );
      }
      return ApiError.conflict("Duplicate resource conflict.");
    }
    case "23503":
      return ApiError.badRequest("Referenced resource does not exist.");
    case "23514":
      return ApiError.badRequest("Request violates a data integrity constraint.");
    case "22P02":
      return ApiError.badRequest("Invalid input syntax.");
    default:
      return null;
  }
}

// eslint-disable-next-line no-unused-vars
const errorMiddleware = (err, req, res, next) => {
  let normalizedError = err;

  // Handle oversized request bodies rejected by express.json / body-parser
  if (err.type === "entity.too.large" || err.status === 413) {
    normalizedError = ApiError.payloadTooLarge();
  } else if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    normalizedError = ApiError.badRequest("Malformed JSON payload.");
  } else if (err.code) {
    const pgMapped = mapPostgresError(err);
    if (pgMapped) {
      normalizedError = pgMapped;
    }
  } else if (err.name === "TokenExpiredError") {
    normalizedError = ApiError.unauthorized("Authentication token has expired.");
  } else if (err.name === "JsonWebTokenError") {
    normalizedError = ApiError.unauthorized("Invalid authentication token.");
  }

  const statusCode =
    normalizedError.statusCode && Number.isInteger(normalizedError.statusCode)
      ? normalizedError.statusCode
      : 500;

  const isClientError = statusCode >= 400 && statusCode < 500;
  const message =
    isClientError || !env.IS_PRODUCTION
      ? normalizedError.message || "Internal server error."
      : "Internal server error.";

  // Log server errors and unexpected failures without leaking credentials or headers
  if (!isClientError) {
    console.error(
      JSON.stringify({
        level: "error",
        event: "unhandled_error",
        method: req.method,
        path: req.originalUrl,
        statusCode,
        message: err.message,
        code: err.code || undefined,
        stack: env.IS_PRODUCTION ? undefined : err.stack,
        timestamp: new Date().toISOString(),
      })
    );
  }

  const errors = Array.isArray(normalizedError.errors) ? normalizedError.errors : [];
  return sendError(res, statusCode, message, errors);
};

module.exports = errorMiddleware;
