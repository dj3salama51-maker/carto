import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type CartoDb = DatabaseSync;

export function createDatabase(dbPath: string): CartoDb {
  if (dbPath !== ':memory:') {
    const resolved = path.resolve(dbPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    const db = new DatabaseSync(resolved);
    configureDb(db);
    initSchema(db);
    return db;
  }

  const db = new DatabaseSync(':memory:');
  configureDb(db);
  initSchema(db);
  return db;
}

function configureDb(db: DatabaseSync): void {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA cache_size = -64000;');
  db.exec('PRAGMA temp_store = MEMORY;');
}

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string
): void {
  const columns = db
    .prepare(`PRAGMA table_info(${table})`)
    .all() as unknown as Array<{ name: string }>;
  const exists = columns.some((c) => c.name === column);
  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

function migrateUsersTableForMerchantRole(db: DatabaseSync): void {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;
  if (!row?.sql || row.sql.includes("'merchant'")) {
    return;
  }

  // Safely rebuild users table to widen role CHECK constraint for merchant portal accounts
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN;
    CREATE TABLE users_new (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('customer', 'driver', 'admin', 'merchant')),
      lang TEXT NOT NULL DEFAULT 'ar',
      store_id TEXT,
      last_lat REAL,
      last_lng REAL,
      last_address TEXT NOT NULL DEFAULT '',
      last_location_updated_at TEXT,
      created_at TEXT NOT NULL
    );
    INSERT INTO users_new (
      id, email, password_hash, name, phone, role, lang,
      last_lat, last_lng, last_address, last_location_updated_at, created_at
    )
    SELECT
      id, email, password_hash, name, phone, role, lang,
      last_lat, last_lng, last_address, last_location_updated_at, created_at
    FROM users;
    DROP TABLE users;
    ALTER TABLE users_new RENAME TO users;
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('customer', 'driver', 'admin', 'merchant')),
      lang TEXT NOT NULL DEFAULT 'ar',
      store_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saved_addresses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      label TEXT NOT NULL,
      address_text TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      building TEXT NOT NULL DEFAULT '',
      floor TEXT NOT NULL DEFAULT '',
      apartment TEXT NOT NULL DEFAULT '',
      landmark TEXT NOT NULL DEFAULT '',
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stores (
      id TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      description_ar TEXT NOT NULL,
      description_en TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('restaurant', 'supermarket', 'pharmacy', 'general')),
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      address_ar TEXT NOT NULL,
      address_en TEXT NOT NULL,
      rating REAL NOT NULL DEFAULT 4.5,
      review_count INTEGER NOT NULL DEFAULT 120,
      prep_minutes INTEGER NOT NULL DEFAULT 15,
      delivery_fee_base REAL NOT NULL DEFAULT 15,
      image_emoji TEXT NOT NULL DEFAULT '🏪',
      cover_url TEXT NOT NULL DEFAULT '',
      badge_ar TEXT NOT NULL DEFAULT '',
      badge_en TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      is_open INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      description_ar TEXT NOT NULL,
      description_en TEXT NOT NULL,
      price REAL NOT NULL,
      category TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      image_emoji TEXT NOT NULL DEFAULT '📦',
      image_url TEXT NOT NULL DEFAULT '',
      popular INTEGER NOT NULL DEFAULT 0,
      rating REAL NOT NULL DEFAULT 4.5,
      is_available INTEGER NOT NULL DEFAULT 1,
      weight_kg REAL NOT NULL DEFAULT 0.5,
      FOREIGN KEY(store_id) REFERENCES stores(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS drivers (
      user_id TEXT PRIMARY KEY,
      vehicle_type TEXT NOT NULL CHECK(vehicle_type IN ('motorcycle', 'car', 'bicycle')),
      plate_number TEXT NOT NULL,
      is_online INTEGER NOT NULL DEFAULT 1,
      is_available INTEGER NOT NULL DEFAULT 1,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      heading REAL NOT NULL DEFAULT 0,
      speed_kmh REAL NOT NULL DEFAULT 0,
      rating REAL NOT NULL DEFAULT 4.8,
      completed_trips INTEGER NOT NULL DEFAULT 0,
      total_earnings REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY,
      favorite_categories_json TEXT NOT NULL DEFAULT '[]',
      preferred_tags_json TEXT NOT NULL DEFAULT '[]',
      price_tier TEXT NOT NULL DEFAULT 'balanced',
      delivery_priority TEXT NOT NULL DEFAULT 'balanced',
      dietary_notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_preference_signals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      signal_type TEXT NOT NULL,
      category TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      store_id TEXT,
      product_id TEXT,
      weight REAL NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      store_id TEXT NOT NULL,
      driver_id TEXT,
      status TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      promo_code TEXT,
      discount_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      delivery_address TEXT NOT NULL,
      delivery_lat REAL NOT NULL,
      delivery_lng REAL NOT NULL,
      delivery_details_json TEXT,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      notes TEXT NOT NULL DEFAULT '',
      rejected_driver_ids_json TEXT NOT NULL DEFAULT '[]',
      dispatch_score_json TEXT,
      timeline_json TEXT NOT NULL DEFAULT '[]',
      rating_given_json TEXT,
      ai_assisted INTEGER NOT NULL DEFAULT 0,
      eta_minutes INTEGER NOT NULL DEFAULT 25,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(customer_id) REFERENCES users(id),
      FOREIGN KEY(store_id) REFERENCES stores(id),
      FOREIGN KEY(driver_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS order_messages (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_reviews (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      store_id TEXT NOT NULL,
      driver_id TEXT,
      store_rating INTEGER NOT NULL,
      driver_rating INTEGER NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS promo_codes (
      code TEXT PRIMARY KEY,
      description_ar TEXT NOT NULL,
      description_en TEXT NOT NULL,
      discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'fixed', 'free_delivery')),
      value REAL NOT NULL,
      min_order REAL NOT NULL DEFAULT 0,
      max_discount REAL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS user_favorites (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK(target_type IN ('store', 'product')),
      target_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, target_type, target_id),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_orders_driver ON orders(driver_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_signals_user ON user_preference_signals(user_id);
    CREATE INDEX IF NOT EXISTS idx_messages_order ON order_messages(order_id);
    CREATE INDEX IF NOT EXISTS idx_favorites_user ON user_favorites(user_id);

    CREATE TABLE IF NOT EXISTS delivery_zones (
      id TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Cairo',
      center_lat REAL NOT NULL,
      center_lng REAL NOT NULL,
      radius_km REAL NOT NULL DEFAULT 4,
      surge_multiplier REAL NOT NULL DEFAULT 1,
      base_fee_override REAL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallets (
      user_id TEXT PRIMARY KEY,
      balance REAL NOT NULL DEFAULT 0,
      loyalty_points INTEGER NOT NULL DEFAULT 0,
      lifetime_earned REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      points_delta INTEGER NOT NULL DEFAULT 0,
      description_ar TEXT NOT NULL,
      description_en TEXT NOT NULL,
      order_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS driver_payouts (
      id TEXT PRIMARY KEY,
      driver_id TEXT NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      method TEXT NOT NULL DEFAULT 'instapay',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      processed_at TEXT,
      FOREIGN KEY(driver_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      body_ar TEXT NOT NULL,
      body_en TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'order',
      order_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(user_id);
    CREATE INDEX IF NOT EXISTS idx_payouts_driver ON driver_payouts(driver_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);

    CREATE TABLE IF NOT EXISTS ai_api_keys (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      provider TEXT NOT NULL CHECK(provider IN ('gemini', 'groq', 'openai')),
      api_key TEXT NOT NULL,
      model TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 1,
      request_count INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT,
      last_error TEXT,
      cooldown_until TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallet_topup_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL,
      reference_code TEXT NOT NULL UNIQUE,
      sender_info TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      processed_at TEXT,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS instapay_receipts (
      id TEXT PRIMARY KEY,
      amount REAL NOT NULL,
      reference_code TEXT NOT NULL UNIQUE,
      sender_info TEXT NOT NULL DEFAULT '',
      raw_text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unmatched',
      matched_target TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS driver_settlements (
      id TEXT PRIMARY KEY,
      driver_id TEXT NOT NULL,
      cycle TEXT NOT NULL CHECK(cycle IN ('weekly', 'monthly', 'custom')),
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      order_count INTEGER NOT NULL DEFAULT 0,
      total_road_km REAL NOT NULL DEFAULT 0,
      gross_delivery_fees_egp REAL NOT NULL DEFAULT 0,
      driver_earnings_egp REAL NOT NULL DEFAULT 0,
      tips_total_egp REAL NOT NULL DEFAULT 0,
      cash_collected_egp REAL NOT NULL DEFAULT 0,
      platform_commission_egp REAL NOT NULL DEFAULT 0,
      adjustments_net_egp REAL NOT NULL DEFAULT 0,
      net_settlement_egp REAL NOT NULL DEFAULT 0,
      direction TEXT NOT NULL DEFAULT 'balanced',
      method TEXT NOT NULL DEFAULT 'instapay',
      reference_code TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      created_by TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL,
      FOREIGN KEY(driver_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS driver_ledger_transactions (
      id TEXT PRIMARY KEY,
      driver_id TEXT NOT NULL,
      order_id TEXT,
      settlement_id TEXT,
      type TEXT NOT NULL CHECK(type IN ('delivery_earning', 'tip_earning', 'cash_collected', 'bonus', 'deduction', 'settlement_payout')),
      amount_egp REAL NOT NULL DEFAULT 0,
      gross_delivery_fee_egp REAL NOT NULL DEFAULT 0,
      platform_commission_egp REAL NOT NULL DEFAULT 0,
      cash_collected_egp REAL NOT NULL DEFAULT 0,
      distance_km REAL NOT NULL DEFAULT 0,
      description_ar TEXT NOT NULL,
      description_en TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unsettled' CHECK(status IN ('unsettled', 'settled')),
      created_at TEXT NOT NULL,
      FOREIGN KEY(driver_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_ledger_driver_status_created ON driver_ledger_transactions(driver_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ledger_order ON driver_ledger_transactions(order_id);
    CREATE INDEX IF NOT EXISTS idx_settlements_driver_created ON driver_settlements(driver_id, created_at DESC);

    -- Production composite indexes for million-row scalability
    CREATE INDEX IF NOT EXISTS idx_stores_geo ON stores(is_open, category, lat, lng);
    CREATE INDEX IF NOT EXISTS idx_products_store_avail ON products(store_id, is_available, popular);
    CREATE INDEX IF NOT EXISTS idx_drivers_dispatch ON drivers(is_online, is_available, lat, lng);
    CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders(customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_driver_status ON orders(driver_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_store_created ON orders(store_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_user_created ON wallet_transactions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_topups_status_created ON wallet_topup_requests(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_instapay_receipts_status ON instapay_receipts(status, amount, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_keys_pool ON ai_api_keys(is_active, priority, request_count);
  `);

  // Safe idempotent migrations for existing Phase 1 SQLite files
  ensureColumn(db, 'saved_addresses', 'building', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'saved_addresses', 'floor', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'saved_addresses', 'apartment', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'saved_addresses', 'landmark', "TEXT NOT NULL DEFAULT ''");

  ensureColumn(db, 'stores', 'review_count', 'INTEGER NOT NULL DEFAULT 120');
  ensureColumn(db, 'stores', 'cover_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'stores', 'badge_ar', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'stores', 'badge_en', "TEXT NOT NULL DEFAULT ''");

  ensureColumn(db, 'products', 'image_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'products', 'popular', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn(db, 'orders', 'promo_code', 'TEXT');
  ensureColumn(db, 'orders', 'discount_amount', 'REAL NOT NULL DEFAULT 0');
  ensureColumn(db, 'orders', 'delivery_details_json', 'TEXT');
  ensureColumn(db, 'orders', 'timeline_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'orders', 'rating_given_json', 'TEXT');
  ensureColumn(db, 'orders', 'tip_amount', 'REAL NOT NULL DEFAULT 0');
  ensureColumn(db, 'orders', 'surge_multiplier', 'REAL NOT NULL DEFAULT 1');
  ensureColumn(db, 'orders', 'zone_id', 'TEXT');
  ensureColumn(db, 'orders', 'scheduled_for', 'TEXT');
  ensureColumn(db, 'orders', 'loyalty_points_earned', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn(db, 'users', 'last_lat', 'REAL');
  ensureColumn(db, 'users', 'last_lng', 'REAL');
  ensureColumn(db, 'users', 'last_address', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'users', 'last_location_updated_at', 'TEXT');
  ensureColumn(db, 'users', 'store_id', 'TEXT');

  migrateUsersTableForMerchantRole(db);

  ensureColumn(db, 'drivers', 'gps_source', "TEXT NOT NULL DEFAULT 'stored'");
  ensureColumn(db, 'drivers', 'last_live_gps_at', 'TEXT');

  ensureColumn(db, 'orders', 'payment_status', "TEXT NOT NULL DEFAULT 'unpaid'");
  ensureColumn(db, 'orders', 'payment_reference', 'TEXT');
  ensureColumn(db, 'orders', 'instapay_sender', 'TEXT');
  ensureColumn(db, 'orders', 'route_distance_km', 'REAL');
  ensureColumn(db, 'orders', 'route_duration_minutes', 'INTEGER');
  ensureColumn(db, 'orders', 'route_source', "TEXT NOT NULL DEFAULT 'fallback_road'");
  ensureColumn(db, 'orders', 'route_geometry_json', 'TEXT');
  ensureColumn(db, 'orders', 'pricing_breakdown_json', 'TEXT');
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_orders_payment_ref ON orders(payment_reference);
    CREATE INDEX IF NOT EXISTS idx_orders_payment_method ON orders(payment_method, payment_status, created_at DESC);
  `);
}
