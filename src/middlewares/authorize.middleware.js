const ApiError = require("../utils/ApiError");

/**
 * Resource-level Authorization Guard (Express middleware equivalent of a Roles/Ownership Guard).
 *
 * Security policy: returns HTTP 404 for both missing records and records owned by another user
 * so callers cannot probe whether another user's UUID exists (prevents IDOR + enumeration).
 *
 * @param {Function} getResourceOwner - async (req) => ({ id, user_id } | null)
 * @param {string} resourceName - human-readable resource label for error messages
 */
const authorizeOwnership = (getResourceOwner, resourceName = "Resource") => {
  return async (req, res, next) => {
    try {
      if (!req.user || !req.user.id) {
        return next(new ApiError(401, "Authentication required."));
      }

      const resource = await getResourceOwner(req);

      if (!resource || resource.user_id !== req.user.id) {
        return next(new ApiError(404, `${resourceName} not found.`));
      }

      req.resource = resource;
      return next();
    } catch (error) {
      return next(error);
    }
  };
};

module.exports = { authorizeOwnership };
