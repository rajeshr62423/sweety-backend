const express = require("express");
const { checkDatabaseHealth } = require("./config/database");
const { env } = require("./config/environment");
const {
  corsMiddleware,
  enforceHttps,
  helmetConfig,
} = require("./config/security");
const { generalApiLimiter } = require("./middlewares/rateLimit.middleware");
const notFoundMiddleware = require("./middlewares/notFound.middleware");
const errorMiddleware = require("./middlewares/error.middleware");
const authRoutes = require("./routes/auth.routes");
const readingRoutes = require("./routes/reading.routes");
const reportRoutes = require("./routes/report.routes");

const app = express();

// Trust first proxy when deployed behind a reverse proxy so client IPs are accurate
if (env.IS_PRODUCTION) {
  app.set("trust proxy", 1);
}

app.disable("x-powered-by");

// Security headers, HTTPS enforcement (production), & strict CORS
app.use(helmetConfig);
app.use(enforceHttps);
app.use(corsMiddleware);

// Body parsing with strict size limit
app.use(express.json({ limit: env.BODY_LIMIT }));
app.use(express.urlencoded({ extended: false, limit: env.BODY_LIMIT }));

// Structured request logger — intentionally excludes headers, cookies, bodies, and tokens
if (!env.IS_TEST) {
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      console.log(
        JSON.stringify({
          level: "info",
          event: "http_request",
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
          timestamp: new Date().toISOString(),
        })
      );
    });
    next();
  });
}

// Health check endpoint (outside general API rate limiter for load-balancer probes)
app.get("/health", async (req, res) => {
  try {
    await checkDatabaseHealth();
    return res.status(200).json({
      success: true,
      status: "ok",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(503).json({
      success: false,
      status: "degraded",
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });
  }
});

// General rate limiter across API routes
app.use("/api", generalApiLimiter);

// Feature routers
app.use("/api/auth", authRoutes);
app.use("/api/readings", readingRoutes);
app.use("/api/reports", reportRoutes);

// 404 and centralized error handling
app.use(notFoundMiddleware);
app.use(errorMiddleware);

module.exports = app;
