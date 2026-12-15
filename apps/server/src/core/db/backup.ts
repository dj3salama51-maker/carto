import type { CartoDb } from './database.js';

export const BACKUP_TABLES = [
  'users',
  'stores',
  'products',
  'drivers',
  'saved_addresses',
  'user_preferences',
  'user_preference_signals',
  'user_favorites',
  'promo_codes',
  'delivery_zones',
  'wallets',
  'wallet_transactions',
  'wallet_topup_requests',
  'driver_payouts',
  'driver_settlements',
  'driver_ledger_transactions',
  'orders',
  'order_messages',
  'order_reviews',
  'notifications',
  'ai_api_keys',
  'system_settings',
  'instapay_receipts',
] as const;

export interface CartoBackupPayload {
  version: number;
  exportedAt: string;
  tables: Record<string, Array<Record<string, unknown>>>;
}

export function exportDatabaseBackup(db: CartoDb): CartoBackupPayload {
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  for (const table of BACKUP_TABLES) {
    try {
      const rows = db.prepare(`SELECT * FROM ${table}`).all() as Array<
        Record<string, unknown>
      >;
      tables[table] = rows;
    } catch {
      tables[table] = [];
    }
  }
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    tables,
  };
}

export function restoreDatabaseBackup(
  db: CartoDb,
  payload: CartoBackupPayload
): { restoredRows: number; tablesRestored: number } {
  if (!payload || payload.version !== 1 || !payload.tables || typeof payload.tables !== 'object') {
    throw new Error('Invalid Carto backup file format');
  }

  let restoredRows = 0;
  let tablesRestored = 0;

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const table of [...BACKUP_TABLES].reverse()) {
      if (Array.isArray(payload.tables[table])) {
        db.exec(`DELETE FROM ${table};`);
      }
    }

    for (const table of BACKUP_TABLES) {
      const rows = payload.tables[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;

      const tableColsInfo = db
        .prepare(`PRAGMA table_info(${table})`)
        .all() as unknown as Array<{ name: string }>;
      const validColSet = new Set(tableColsInfo.map((c) => c.name));

      const firstRowCols = Object.keys(rows[0]).filter((c) => validColSet.has(c));
      if (firstRowCols.length === 0) continue;

      const colSql = firstRowCols.join(', ');
      const placeholders = firstRowCols.map(() => '?').join(', ');
      const insertStmt = db.prepare(
        `INSERT OR REPLACE INTO ${table} (${colSql}) VALUES (${placeholders})`
      );

      for (const row of rows) {
        const values = firstRowCols.map((c) => {
          const v = row[c];
          return v === undefined ? null : (v as string | number | null);
        });
        insertStmt.run(...values);
        restoredRows++;
      }
      tablesRestored++;
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }

  return { restoredRows, tablesRestored };
}
