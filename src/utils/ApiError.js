class ApiError extends Error {
  constructor(statusCode, message, errors = []) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.errors = Array.isArray(errors) ? errors : [];
    this.isOperational = true;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  static badRequest(message = "Bad request.", errors = []) {
    return new ApiError(400, message, errors);
  }

  static unauthorized(message = "Authentication required.", errors = []) {
    return new ApiError(401, message, errors);
  }

  static forbidden(message = "Access forbidden.", errors = []) {
    return new ApiError(403, message, errors);
  }

  static notFound(message = "Resource not found.", errors = []) {
    return new ApiError(404, message, errors);
  }

  static conflict(message = "Resource conflict.", errors = []) {
    return new ApiError(409, message, errors);
  }

  static payloadTooLarge(
    message = "Request payload exceeds the maximum allowed size.",
    errors = []
  ) {
    return new ApiError(413, message, errors);
  }

  static tooManyRequests(
    message = "Too many requests. Please try again later.",
    errors = []
  ) {
    return new ApiError(429, message, errors);
  }

  static internal(message = "Internal server error.") {
    return new ApiError(500, message, []);
  }
}

module.exports = ApiError;
