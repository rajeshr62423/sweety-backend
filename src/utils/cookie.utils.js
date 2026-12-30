const { env } = require("../config/environment");

/**
 * Minimal, zero-dependency Cookie header parser.
 */
function parseCookies(req) {
  const header = req?.headers?.cookie;
  const cookies = {};

  if (!header || typeof header !== "string") {
    return cookies;
  }

  header.split(";").forEach((part) => {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) return;

    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!name) return;

    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  });

  return cookies;
}

function getRefreshCookieOptions({ rememberMe = false, maxAgeMs = null } = {}) {
  const options = {
    httpOnly: true,
    secure: env.REFRESH_COOKIE_SECURE,
    sameSite: env.REFRESH_COOKIE_SAMESITE,
    path: "/api/auth",
  };

  // Persistent cookie ONLY when Remember Me is enabled.
  // When false, omitting maxAge/expires makes this a true browser session cookie.
  if (rememberMe && Number.isFinite(maxAgeMs) && maxAgeMs > 0) {
    options.maxAge = maxAgeMs;
  }

  return options;
}

function setRefreshCookie(res, token, { rememberMe = false, maxAgeMs = null } = {}) {
  res.cookie(
    env.REFRESH_COOKIE_NAME,
    token,
    getRefreshCookieOptions({ rememberMe, maxAgeMs })
  );
}

function clearRefreshCookie(res) {
  res.clearCookie(env.REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.REFRESH_COOKIE_SECURE,
    sameSite: env.REFRESH_COOKIE_SAMESITE,
    path: "/api/auth",
  });
}

function getRefreshTokenFromRequest(req) {
  const cookies = parseCookies(req);
  return cookies[env.REFRESH_COOKIE_NAME] || null;
}

module.exports = {
  parseCookies,
  getRefreshCookieOptions,
  setRefreshCookie,
  clearRefreshCookie,
  getRefreshTokenFromRequest,
};
