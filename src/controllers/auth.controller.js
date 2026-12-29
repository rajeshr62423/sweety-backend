const authService = require("../services/auth.service");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/ApiResponse");

const signup = asyncHandler(async (req, res) => {
  const result = await authService.signup(req.validated.body);
  return sendSuccess(res, 201, {
    message: "Account created successfully.",
    data: result,
  });
});

const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.validated.body);
  return sendSuccess(res, 200, {
    message: "Signed in successfully.",
    data: result,
  });
});

const logout = asyncHandler(async (req, res) => {
  // Stateless JWT logout: client discards its token.
  // Production revocation lists can be plugged in here if required.
  return sendSuccess(res, 200, {
    message: "Logged out successfully.",
  });
});

const getMe = asyncHandler(async (req, res) => {
  const user = await authService.getCurrentUser(req.user.id);
  return sendSuccess(res, 200, {
    data: { user },
  });
});

module.exports = {
  signup,
  login,
  logout,
  getMe,
};
