-- Carto Phase 2+ Horizontal Scale Schema: PostgreSQL 16 + PostGIS
-- Enables R-tree spatial geo-indexing (`ST_DWithin` / `<->`) across millions of users & drivers.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer', 'driver', 'admin', 'merchant')),
  lang TEXT NOT NULL DEFAULT 'ar',
  store_id TEXT,
  last_location GEOGRAPHY(POINT, 4326),
  last_address TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delivery_zones (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Cairo',
  center GEOGRAPHY(POINT, 4326) NOT NULL,
  radius_km DOUBLE PRECISION NOT NULL DEFAULT 4.0,
  surge_multiplier DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  base_fee_override DOUBLE PRECISION,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  description_ar TEXT NOT NULL,
  description_en TEXT NOT NULL,
  category TEXT NOT NULL,
  location GEOGRAPHY(POINT, 4326) NOT NULL,
  address_ar TEXT NOT NULL,
  address_en TEXT NOT NULL,
  rating DOUBLE PRECISION NOT NULL DEFAULT 4.5,
  review_count INTEGER NOT NULL DEFAULT 120,
  prep_minutes INTEGER NOT NULL DEFAULT 15,
  delivery_fee_base DOUBLE PRECISION NOT NULL DEFAULT 15,
  is_open BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS drivers (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  vehicle_type TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  is_online BOOLEAN NOT NULL DEFAULT TRUE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  location GEOGRAPHY(POINT, 4326) NOT NULL,
  gps_source TEXT NOT NULL DEFAULT 'stored',
  last_live_gps_at TIMESTAMPTZ,
  rating DOUBLE PRECISION NOT NULL DEFAULT 4.8,
  completed_trips INTEGER NOT NULL DEFAULT 0,
  total_earnings DOUBLE PRECISION NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stores_location_gist ON stores USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_drivers_location_gist ON drivers USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_zones_center_gist ON delivery_zones USING GIST (center);

-- Fast Nearest-Driver PostGIS Query Example:
-- SELECT user_id, ST_Distance(location, ST_MakePoint($lng, $lat)::geography) / 1000.0 AS km
-- FROM drivers
-- WHERE is_online = TRUE AND is_available = TRUE
--   AND ST_DWithin(location, ST_MakePoint($lng, $lat)::geography, 10000)
-- ORDER BY location <-> ST_MakePoint($lng, $lat)::geography
-- LIMIT 10;
