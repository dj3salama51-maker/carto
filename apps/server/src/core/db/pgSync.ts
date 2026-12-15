import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Client } from 'pg';
import type { PersistenceStatus } from '@carto/shared';
import { config } from '../config.js';
import type { CartoDb } from './database.js';

function createPgClient(databaseUrl: string, useSsl: boolean): Client {
  return new Client({
    connectionString: databaseUrl,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 8_000,
  });
}

async function connectPg(databaseUrl: string): Promise<Client> {
  const preferNoSsl =
    databaseUrl.includes('localhost') ||
    databaseUrl.includes('127.0.0.1') ||
    databaseUrl.includes('.railway.internal') ||
    databaseUrl.includes('sslmode=disable');

  const first = createPgClient(databaseUrl, !preferNoSsl);
  try {
    await first.connect();
    return first;
  } catch (err) {
    await first.end().catch(() => {});
    // Retry with opposite SSL setting once cleanly
    const second = createPgClient(databaseUrl, preferNoSsl);
    try {
      await second.connect();
      return second;
    } catch {
      await second.end().catch(() => {});
      throw err;
    }
  }
}

async function ensureSnapshotTable(client: Client): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS carto_db_snapshots (
      id TEXT PRIMARY KEY,
      payload BYTEA NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
}

/**
 * Restores the SQLite database binary from PostgreSQL on container boot
 * if the local container file does not yet exist (e.g. after a Railway redeploy).
 */
export async function restoreFromPostgresIfNeeded(
  dbPath: string,
  databaseUrl: string
): Promise<{ restored: boolean; syncedAt: string | null }> {
  if (!databaseUrl || !dbPath || dbPath === ':memory:') {
    return { restored: false, syncedAt: null };
  }

  const resolved = path.resolve(dbPath);
  const localExists = fs.existsSync(resolved) && fs.statSync(resolved).size > 0;
  let client: Client | null = null;

  try {
    client = await connectPg(databaseUrl);
    await ensureSnapshotTable(client);
    const res = await client.query<{ payload: Buffer; updated_at: string }>(
      "SELECT payload, updated_at FROM carto_db_snapshots WHERE id = 'primary'"
    );
    const row = res.rows[0];
    if (!row || !row.payload || row.payload.length === 0) {
      return { restored: false, syncedAt: null };
    }

    if (localExists) {
      return { restored: false, syncedAt: row.updated_at };
    }

    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    let dbBytes: Buffer;
    try {
      dbBytes = zlib.gunzipSync(row.payload);
    } catch {
      dbBytes = row.payload;
    }

    const tmpRestore = `${resolved}.restore-${Date.now()}`;
    fs.writeFileSync(tmpRestore, dbBytes);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(`${resolved}${suffix}`)) {
        fs.rmSync(`${resolved}${suffix}`, { force: true });
      }
    }
    fs.renameSync(tmpRestore, resolved);
    console.log(
      `[Carto Persistence] Restored database from PostgreSQL snapshot (${row.updated_at})`
    );
    return { restored: true, syncedAt: row.updated_at };
  } catch (err) {
    console.error(
      '[Carto Persistence] Failed to check/restore PostgreSQL snapshot:',
      (err as Error).message
    );
    return { restored: false, syncedAt: null };
  } finally {
    if (client) {
      await client.end().catch(() => {});
    }
  }
}

export interface SnapshotSyncManager {
  scheduleSync: () => void;
  flushNow: () => Promise<boolean>;
  getStatus: () => PersistenceStatus;
  dispose: () => void;
}

export function createSnapshotSyncManager(
  db: CartoDb,
  dbPath: string,
  databaseUrl: string,
  initialSyncedAt: string | null = null
): SnapshotSyncManager {
  let timer: NodeJS.Timeout | null = null;
  let periodicTimer: NodeJS.Timeout | null = null;
  let dirty = false;
  let inFlight: Promise<boolean> | null = null;
  let lastSyncedAt = initialSyncedAt;
  let closed = false;

  const canPgSync = Boolean(databaseUrl && dbPath && dbPath !== ':memory:');

  const performSync = async (): Promise<boolean> => {
    if (!canPgSync) return false;
    const snapPath = path.join(
      os.tmpdir(),
      `carto-snap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.db`
    );
    let client: Client | null = null;
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      const escapedPath = snapPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escapedPath}';`);
      const rawBytes = await fs.promises.readFile(snapPath);
      const gzBytes = zlib.gzipSync(rawBytes, { level: 6 });
      const now = new Date().toISOString();

      client = await connectPg(databaseUrl);
      await ensureSnapshotTable(client);
      await client.query(
        `
          INSERT INTO carto_db_snapshots (id, payload, updated_at)
          VALUES ('primary', $1, $2)
          ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at
        `,
        [gzBytes, now]
      );
      lastSyncedAt = now;
      dirty = false;
      return true;
    } catch (err) {
      console.error(
        '[Carto Persistence] Snapshot sync error:',
        (err as Error).message
      );
      return false;
    } finally {
      if (client) {
        await client.end().catch(() => {});
      }
      await fs.promises.rm(snapPath, { force: true }).catch(() => {});
    }
  };

  const flushNow = async (): Promise<boolean> => {
    if (!canPgSync) return false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (inFlight) {
      await inFlight;
    }
    inFlight = performSync().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  const scheduleSync = () => {
    if (!canPgSync || closed) return;
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flushNow();
    }, 2000);
    timer.unref();
  };

  if (canPgSync) {
    periodicTimer = setInterval(() => {
      if (dirty && !inFlight) {
        void flushNow();
      }
    }, 25_000);
    periodicTimer.unref();
  }

  const getStatus = (): PersistenceStatus => {
    if (canPgSync) {
      return {
        mode: 'postgres-sync',
        isPersistent: true,
        dbPath,
        lastSyncedAt,
      };
    }

    const usingMountedVol =
      Boolean(config.railwayVolumePath) &&
      path.resolve(dbPath).startsWith(path.resolve(config.railwayVolumePath));
    const localDiskOk =
      !process.env.RAILWAY_ENVIRONMENT &&
      !dbPath.startsWith('/tmp') &&
      dbPath !== ':memory:';

    return {
      mode: usingMountedVol || localDiskOk ? 'volume' : 'ephemeral',
      isPersistent: usingMountedVol || localDiskOk,
      dbPath,
      lastSyncedAt,
    };
  };

  const dispose = () => {
    closed = true;
    if (timer) clearTimeout(timer);
    if (periodicTimer) clearInterval(periodicTimer);
  };

  return { scheduleSync, flushNow, getStatus, dispose };
}
