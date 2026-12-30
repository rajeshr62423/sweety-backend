const authService = require("../services/auth.service");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/ApiResponse");
const {
  clearRefreshCookie,
  getRefreshTokenFromRequest,
  setRefreshCookie,
} = require("../utils/cookie.utils");

const signup = asyncHandler(async (req, res) => {
  const { user, token, rememberMe, refreshToken, refreshMaxAgeMs } =
    await authService.signup(req.validated.body);

  setRefreshCookie(res, refreshToken, {
    rememberMe,
    maxAgeMs: refreshMaxAgeMs,
  });

  return sendSuccess(res, 201, {
    message: "Account created successfully.",
    data: { user, token, rememberMe },
  });
});

const login = asyncHandler(async (req, res) => {
  const { user, token, rememberMe, refreshToken, refreshMaxAgeMs } =
    await authService.login(req.validated.body);

  setRefreshCookie(res, refreshToken, {
    rememberMe,
    maxAgeMs: refreshMaxAgeMs,
  });

  return sendSuccess(res, 200, {
    message: "Signed in successfully.",
    data: { user, token, rememberMe },
  });
});

const refresh = asyncHandler(async (req, res) => {
  const rawRefreshToken = getRefreshTokenFromRequest(req);
  try {
    const { user, token, rememberMe, refreshToken, refreshMaxAgeMs } =
      await authService.refreshSession(rawRefreshToken);

    setRefreshCookie(res, refreshToken, {
      rememberMe,
      maxAgeMs: refreshMaxAgeMs,
    });

    return sendSuccess(res, 200, {
      message: "Session refreshed.",
      data: { user, token, rememberMe },
    });
  } catch (error) {
    clearRefreshCookie(res);
    throw error;
  }
});

const logout = asyncHandler(async (req, res) => {
  const rawRefreshToken = getRefreshTokenFromRequest(req);
  await authService.logout(rawRefreshToken);
  clearRefreshCookie(res);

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
  refresh,
  logout,
  getMe,
};
