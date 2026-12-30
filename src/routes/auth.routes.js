const express = require("express");
const authController = require("../controllers/auth.controller");
const authenticate = require("../middlewares/authenticate.middleware");
const validate = require("../middlewares/validate.middleware");
const {
  loginRateLimiter,
  signupRateLimiter,
} = require("../middlewares/rateLimit.middleware");
const {
  loginSchema,
  signupSchema,
} = require("../validators/auth.validator");

const router = express.Router();

router.post(
  "/signup",
  signupRateLimiter,
  validate(signupSchema),
  authController.signup
);

router.post(
  "/login",
  loginRateLimiter,
  validate(loginSchema),
  authController.login
);

// Uses HttpOnly refresh cookie; rotates token and issues a short-lived access JWT
router.post("/refresh", authController.refresh);

// Allows revoking refresh cookie even when the access JWT has already expired
router.post("/logout", authController.logout);

router.get("/me", authenticate, authController.getMe);

module.exports = router;
