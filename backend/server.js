import { createApp } from "./app.js";

const { app, db, config } = createApp();

const server = app.listen(config.port, () => {
  console.log(`AquaSentinel API listening at http://localhost:${config.port}`);
  console.log(`SQLite database initialized at ${config.databasePath}`);
});

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {
      // Ignore already-closed database during shutdown.
    }
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
