const ApiError = require("../utils/ApiError");

/**
 * Reusable Zod validation pipeline (Express equivalent of NestJS ValidationPipe).
 * Validates body, query, and params before the controller executes and stores
 * the parsed, coerced result on req.validated.
 */
const validate = (schema) => {
  return (req, res, next) => {
    const result = schema.safeParse({
      body: req.body,
      query: req.query,
      params: req.params,
    });

    if (!result.success) {
      const formattedErrors = result.error.issues.map((issue) => {
        // Drop the leading root container segment ("body", "query", "params")
        const pathWithoutRoot = issue.path.slice(1);
        const field =
          pathWithoutRoot.length > 0
            ? pathWithoutRoot.join(".")
            : issue.path.join(".") || "request";

        return {
          field,
          message: issue.message,
        };
      });

      return next(new ApiError(400, "Validation failed", formattedErrors));
    }

    req.validated = result.data;
    return next();
  };
};

module.exports = validate;
