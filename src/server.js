const app = require("./app");
const { env } = require("./config/environment");
const { checkDatabaseHealth, closePool } = require("./config/database");

let server;

async function startServer() {
  try {
    await checkDatabaseHealth();
    server = app.listen(env.PORT, () => {
      console.log(
        JSON.stringify({
          level: "info",
          event: "server_started",
          port: env.PORT,
          environment: env.NODE_ENV,
          timezone: env.APP_TIMEZONE,
          timestamp: new Date().toISOString(),
        })
      );
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        level: "error",
        event: "server_startup_failed",
        message: error.message,
        timestamp: new Date().toISOString(),
      })
    );
    process.exit(1);
  }
}

async function gracefulShutdown(signal) {
  console.log(
    JSON.stringify({
      level: "info",
      event: "server_shutting_down",
      signal,
      timestamp: new Date().toISOString(),
    })
  );

  const shutdownTimeout = setTimeout(() => {
    console.error("Forced shutdown after timeout.");
    process.exit(1);
  }, 10000);

  if (server) {
    server.close(async () => {
      try {
        await closePool();
        clearTimeout(shutdownTimeout);
        process.exit(0);
      } catch (err) {
        console.error("Error closing database pool:", err.message);
        clearTimeout(shutdownTimeout);
        process.exit(1);
      }
    });
  } else {
    await closePool();
    clearTimeout(shutdownTimeout);
    process.exit(0);
  }
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
  console.error(
    JSON.stringify({
      level: "error",
      event: "unhandled_rejection",
      message: reason instanceof Error ? reason.message : String(reason),
      timestamp: new Date().toISOString(),
    })
  );
  gracefulShutdown("unhandledRejection");
});

process.on("uncaughtException", (err) => {
  console.error(
    JSON.stringify({
      level: "error",
      event: "uncaught_exception",
      message: err.message,
      timestamp: new Date().toISOString(),
    })
  );
  gracefulShutdown("uncaughtException");
});

startServer();
