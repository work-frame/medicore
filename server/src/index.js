// Starts the MediCore API.   npm run dev  (restarts on file changes)   npm start

import { config } from './config.js';
import { createApp } from './app.js';
import { pool } from './db/pool.js';
import { sessionStore } from './session.js';

const app = createApp();
const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`MediCore API on http://127.0.0.1:${config.port} (${config.nodeEnv})`);
  console.log(`Secure cookies: ${config.cookieSecure}. Trust proxy: ${config.trustProxy || 'off'}.`);
});

// Finish in-flight requests, then close the database cleanly on Ctrl+C or a stop signal.
function shutdown(signal) {
  console.log(`\n${signal} received, shutting down.`);
  server.close(async () => {
    await sessionStore.close().catch(() => {});
    await pool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
