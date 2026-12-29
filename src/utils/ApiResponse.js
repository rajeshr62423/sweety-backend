/**
 * Standardized API response envelope for success, pagination, and error payloads.
 */
class ApiResponse {
  constructor({ success = true, message, data, pagination, errors } = {}) {
    this.success = Boolean(success);

    if (message !== undefined) {
      this.message = message;
    }

    if (data !== undefined) {
      this.data = data;
    }

    if (pagination !== undefined) {
      this.pagination = pagination;
    }

    if (errors !== undefined) {
      this.errors = Array.isArray(errors) ? errors : [];
    }
  }

  send(res, statusCode = 200) {
    return res.status(statusCode).json(this);
  }

  static ok(res, data, message) {
    return new ApiResponse({ success: true, message, data }).send(res, 200);
  }

  static created(res, data, message = "Created successfully.") {
    return new ApiResponse({ success: true, message, data }).send(res, 201);
  }

  static paginated(res, data, pagination, message) {
    return new ApiResponse({
      success: true,
      message,
      data,
      pagination,
    }).send(res, 200);
  }

  static error(res, statusCode = 500, message = "Internal server error.", errors = []) {
    return new ApiResponse({
      success: false,
      message,
      errors,
    }).send(res, statusCode);
  }
}

const sendSuccess = (res, statusCode = 200, payload = {}) => {
  return new ApiResponse({
    success: true,
    message: payload.message,
    data: payload.data,
    pagination: payload.pagination,
  }).send(res, statusCode);
};

const sendError = (res, statusCode = 500, message = "Internal server error.", errors = []) => {
  return ApiResponse.error(res, statusCode, message, errors);
};

module.exports = {
  ApiResponse,
  sendSuccess,
  sendError,
};
