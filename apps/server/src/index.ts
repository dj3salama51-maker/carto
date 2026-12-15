import { createApp } from './app.js';
import { config } from './core/config.js';
import { restoreFromPostgresIfNeeded } from './core/db/pgSync.js';

async function bootstrap() {
  const restoreInfo = await restoreFromPostgresIfNeeded(
    config.dbPath,
    config.databaseUrl
  );

  const { httpServer, close } = createApp({
    initialSyncedAt: restoreInfo.syncedAt,
  });

  httpServer.listen(config.port, () => {
    console.log(
      `[Carto Server] running on http://localhost:${config.port} (AI mode: ${config.aiProvider}, demoSeed: ${config.seedDemoData}, db: ${config.dbPath}, pgSync: ${Boolean(config.databaseUrl)})`
    );
  });

  async function shutdown(signal: string) {
    console.log(`[Carto Server] received ${signal}, shutting down gracefully...`);
    try {
      await close();
      process.exit(0);
    } catch (err) {
      console.error('[Carto Server] error during shutdown:', err);
      process.exit(1);
    }
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    console.error('[Carto Server] unhandledRejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[Carto Server] uncaughtException:', err);
  });
}

void bootstrap();
