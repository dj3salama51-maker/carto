import { DEFAULT_CAIRO_CENTER } from '@carto/shared';
import { hashPassword } from '../auth.js';
import { config } from '../config.js';
import type { CartoDb } from './database.js';

export interface SeedOffset {
  id: string;
  dLat: number;
  dLng: number;
}

export const STORE_OFFSETS: SeedOffset[] = [
  // Zone 1 (Downtown — closest to driver1 +0.0042, +0.0033)
  { id: 'store-nile-grill', dLat: 0.0052, dLng: 0.0041 },
  { id: 'store-shifa-pharma', dLat: 0.0022, dLng: 0.0052 },
  { id: 'store-bean-craft', dLat: 0.0065, dLng: 0.0018 },
  // Zone 2 (Zamalek/Dokki — closest to driver2 +0.0115, -0.0102)
  { id: 'store-carto-mart', dLat: 0.0108, dLng: -0.0096 },
  { id: 'store-quick-tech', dLat: 0.0124, dLng: -0.0112 },
  // Zone 3 (Garden City/Maadi — closest to driver3 -0.014, +0.0095)
  { id: 'store-green-bowl', dLat: -0.0132, dLng: 0.0088 },
  { id: 'store-fresh-basket', dLat: -0.0148, dLng: 0.0104 },
  { id: 'store-care-plus', dLat: -0.0125, dLng: 0.0078 },
];

export const DRIVER_OFFSETS: SeedOffset[] = [
  { id: 'user-driver-1', dLat: 0.0042, dLng: 0.0033 },
  { id: 'user-driver-2', dLat: 0.0115, dLng: -0.0102 },
  { id: 'user-driver-3', dLat: -0.014, dLng: 0.0095 },
];

const STORE_MEDIA_BACKFILL: Record<
  string,
  { coverUrl: string; badgeAr: string; badgeEn: string; reviewCount: number }
> = {
  'store-nile-grill': {
    coverUrl:
      'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=900&q=80',
    badgeAr: 'الأكثر طلباً',
    badgeEn: 'Top Rated',
    reviewCount: 412,
  },
  'store-green-bowl': {
    coverUrl:
      'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=900&q=80',
    badgeAr: 'اختيار صحي',
    badgeEn: 'Healthy Choice',
    reviewCount: 328,
  },
  'store-carto-mart': {
    coverUrl:
      'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=900&q=80',
    badgeAr: 'توصيل فائق السرعة',
    badgeEn: 'Express 15m',
    reviewCount: 519,
  },
  'store-fresh-basket': {
    coverUrl:
      'https://images.unsplash.com/photo-1488459716781-31db52582fe9?auto=format&fit=crop&w=900&q=80',
    badgeAr: 'أورجانيك طازج',
    badgeEn: 'Fresh Organic',
    reviewCount: 194,
  },
  'store-shifa-pharma': {
    coverUrl:
      'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=900&q=80',
    badgeAr: 'خدمة 24 ساعة',
    badgeEn: 'Open 24/7',
    reviewCount: 640,
  },
  'store-care-plus': {
    coverUrl:
      'https://images.unsplash.com/photo-1576602976047-174e57a47881?auto=format&fit=crop&w=900&q=80',
    badgeAr: 'عناية فائقة',
    badgeEn: 'Wellness Pro',
    reviewCount: 215,
  },
  'store-bean-craft': {
    coverUrl:
      'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=900&q=80',
    badgeAr: 'قهوة مختصة',
    badgeEn: 'Specialty Roast',
    reviewCount: 387,
  },
  'store-quick-tech': {
    coverUrl:
      'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=900&q=80',
    badgeAr: 'توصيل فوري',
    badgeEn: 'Fast Dispatch',
    reviewCount: 152,
  },
};

const PRODUCT_MEDIA_BACKFILL: Record<string, { imageUrl: string; popular: number }> = {
  'prod-1': {
    imageUrl: 'https://images.unsplash.com/photo-1529193591184-b1d58069ecdd?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-2': {
    imageUrl: 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-3': {
    imageUrl: 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-4': {
    imageUrl: 'https://images.unsplash.com/photo-1561651823-34feb02250e4?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-5': {
    imageUrl: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-6': {
    imageUrl: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-7': {
    imageUrl: 'https://images.unsplash.com/photo-1610970881699-44a5587cabec?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-8': {
    imageUrl: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-9': {
    imageUrl: 'https://images.unsplash.com/photo-1550583724-b2692b85b150?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-10': {
    imageUrl: 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-11': {
    imageUrl: 'https://images.unsplash.com/photo-1533089860892-a7c6f0a88666?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-12': {
    imageUrl: 'https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-13': {
    imageUrl: 'https://images.unsplash.com/photo-1610832958506-aa56368176cf?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-14': {
    imageUrl: 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-15': {
    imageUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-16': {
    imageUrl: 'https://images.unsplash.com/photo-1536591375667-f6e1a7f3451c?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-17': {
    imageUrl: 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-18': {
    imageUrl: 'https://images.unsplash.com/photo-1550572017-edd951b55104?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-19': {
    imageUrl: 'https://images.unsplash.com/photo-1603398938378-e54eab446dde?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-20': {
    imageUrl: 'https://images.unsplash.com/photo-1559757175-5700dde675bc?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-21': {
    imageUrl: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-22': {
    imageUrl: 'https://images.unsplash.com/photo-1577401239170-897942555fb3?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-23': {
    imageUrl: 'https://images.unsplash.com/photo-1584483766114-2cea6facdf57?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-24': {
    imageUrl: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-25': {
    imageUrl: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-26': {
    imageUrl: 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
  'prod-27': {
    imageUrl: 'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?auto=format&fit=crop&w=600&q=80',
    popular: 0,
  },
  'prod-28': {
    imageUrl: 'https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?auto=format&fit=crop&w=600&q=80',
    popular: 1,
  },
};

export function seedDatabase(
  db: CartoDb,
  options?: { seedDemo?: boolean }
): void {
  const shouldSeedDemo = options?.seedDemo ?? config.seedDemoData;
  const now = new Date().toISOString();

  // Always ensure at least one Admin account exists for production operations
  const adminExists = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get();
  if (!adminExists) {
    db.prepare(`
      INSERT OR IGNORE INTO users (id, email, password_hash, name, phone, role, lang, created_at)
      VALUES (?, ?, ?, ?, ?, 'admin', 'ar', ?)
    `).run(
      'user-admin-1',
      config.adminEmail.toLowerCase().trim(),
      hashPassword(config.adminPassword),
      'إدارة Carto',
      '+201099990000',
      now
    );
  }

  // Always ensure baseline payment-receiving settings exist (idempotent)
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
  `);
  insertSetting.run('instapay_handle', '', now);
  insertSetting.run('vodafone_cash_number', '', now);
  insertSetting.run('bank_account_info', '', now);
  insertSetting.run('min_topup_egp', '20', now);

  if (!shouldSeedDemo) {
    return;
  }

  const customerExists = db
    .prepare("SELECT id FROM users WHERE id = 'user-customer-1'")
    .get();
  if (!customerExists) {
    seedInitialEntities(db);
  }

  // Demo promos, rich media, zones, merchant, and test wallet (only when seedDemo === true)
  seedPromosAndBackfillMedia(db);
  seedPhase2To4Data(db);
}

export function purgeDemoData(db: CartoDb): { removed: Record<string, number> } {
  const removed: Record<string, number> = {};
  const demoStoreIds = STORE_OFFSETS.map((s) => s.id);
  const demoDriverIds = DRIVER_OFFSETS.map((d) => d.id);
  const demoUserIds = ['user-customer-1', 'user-merchant-1', ...demoDriverIds];

  const storePh = demoStoreIds.map(() => '?').join(',');
  const userPh = demoUserIds.map(() => '?').join(',');

  db.exec('BEGIN');
  try {
    const rMsg = db
      .prepare(
        `DELETE FROM order_messages WHERE order_id IN (SELECT id FROM orders WHERE customer_id IN (${userPh}) OR store_id IN (${storePh}))`
      )
      .run(...demoUserIds, ...demoStoreIds);
    removed.messages = Number(rMsg.changes ?? 0);

    const rRev = db
      .prepare(
        `DELETE FROM order_reviews WHERE store_id IN (${storePh}) OR customer_id IN (${userPh})`
      )
      .run(...demoStoreIds, ...demoUserIds);
    removed.reviews = Number(rRev.changes ?? 0);

    const rOrd = db
      .prepare(
        `DELETE FROM orders WHERE customer_id IN (${userPh}) OR store_id IN (${storePh})`
      )
      .run(...demoUserIds, ...demoStoreIds);
    removed.orders = Number(rOrd.changes ?? 0);

    const rProd = db
      .prepare(`DELETE FROM products WHERE store_id IN (${storePh})`)
      .run(...demoStoreIds);
    removed.products = Number(rProd.changes ?? 0);

    const rStore = db
      .prepare(`DELETE FROM stores WHERE id IN (${storePh})`)
      .run(...demoStoreIds);
    removed.stores = Number(rStore.changes ?? 0);

    const rUsers = db
      .prepare(`DELETE FROM users WHERE id IN (${userPh})`)
      .run(...demoUserIds);
    removed.users = Number(rUsers.changes ?? 0);

    const rZones = db
      .prepare(
        "DELETE FROM delivery_zones WHERE id IN ('zone-downtown', 'zone-zamalek', 'zone-maadi', 'zone-newcairo')"
      )
      .run();
    removed.zones = Number(rZones.changes ?? 0);

    const rPromos = db
      .prepare("DELETE FROM promo_codes WHERE code IN ('CARTO20', 'FREEDEL', 'WELCOME50')")
      .run();
    removed.promos = Number(rPromos.changes ?? 0);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { removed };
}

function seedPhase2To4Data(db: CartoDb): void {
  const now = new Date().toISOString();
  const baseLat = DEFAULT_CAIRO_CENTER.lat;
  const baseLng = DEFAULT_CAIRO_CENTER.lng;

  const insertZone = db.prepare(`
    INSERT OR IGNORE INTO delivery_zones (
      id, name_ar, name_en, city, center_lat, center_lng, radius_km,
      surge_multiplier, base_fee_override, is_active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  insertZone.run(
    'zone-downtown',
    'وسط البلد والتجمع المركزي',
    'Downtown Cairo',
    'Cairo',
    baseLat + 0.004,
    baseLng + 0.004,
    3.5,
    1.0,
    null,
    now
  );
  insertZone.run(
    'zone-zamalek',
    'الزمالك والدقي',
    'Zamalek & Dokki',
    'Cairo',
    baseLat + 0.012,
    baseLng - 0.01,
    3.5,
    1.15,
    null,
    now
  );
  insertZone.run(
    'zone-maadi',
    'جاردن سيتي والمعادي',
    'Garden City & Maadi',
    'Cairo',
    baseLat - 0.014,
    baseLng + 0.009,
    4.0,
    1.0,
    null,
    now
  );
  insertZone.run(
    'zone-newcairo',
    'القاهرة الجديدة والتجمع',
    'New Cairo',
    'Cairo',
    30.025,
    31.43,
    6.5,
    1.25,
    20,
    now
  );

  // Seed demo Merchant Partner account for Nile Grill
  const merchantPasswordHash = hashPassword('carto123');
  db.prepare(`
    INSERT OR IGNORE INTO users (
      id, email, password_hash, name, phone, role, lang, store_id, created_at
    ) VALUES (?, ?, ?, ?, ?, 'merchant', 'ar', ?, ?)
  `).run(
    'user-merchant-1',
    'merchant@carto.app',
    merchantPasswordHash,
    'شريك نايل جريل',
    '+201055551111',
    'store-nile-grill',
    now
  );

  // Seed welcome wallet for demo customer if not initialized
  const existingWallet = db
    .prepare('SELECT user_id FROM wallets WHERE user_id = ?')
    .get('user-customer-1');
  if (!existingWallet) {
    db.prepare(`
      INSERT OR IGNORE INTO wallets (
        user_id, balance, loyalty_points, lifetime_earned, updated_at
      ) VALUES ('user-customer-1', 250, 120, 250, ?)
    `).run(now);
    db.prepare(`
      INSERT OR IGNORE INTO wallet_transactions (
        id, user_id, type, amount, points_delta, description_ar, description_en, order_id, created_at
      ) VALUES (?, 'user-customer-1', 'topup', 250, 120, ?, ?, NULL, ?)
    `).run(
      'wtx-welcome-1',
      'رصيد ترحيبي + 120 نقطة ولاء في محفظة Carto',
      'Welcome balance + 120 loyalty points in Carto Wallet',
      now
    );
  }
}

function seedPromosAndBackfillMedia(db: CartoDb): void {
  const insertPromo = db.prepare(`
    INSERT OR IGNORE INTO promo_codes (
      code, description_ar, description_en, discount_type, value, min_order, max_discount, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);

  insertPromo.run(
    'CARTO20',
    'خصم 20% على طلبك (بحد أقصى 60 ج.م للطلبات من 120 ج.م)',
    '20% off your order (up to 60 EGP on orders 120+ EGP)',
    'percent',
    20,
    120,
    60
  );
  insertPromo.run(
    'FREEDEL',
    'توصيل مجاني بالكامل للطلبات من 100 ج.م فأكثر',
    'Free GPS delivery on orders 100+ EGP',
    'free_delivery',
    100,
    100,
    null
  );
  insertPromo.run(
    'WELCOME50',
    'خصم فوري 50 ج.م للطلبات من 200 ج.م فأكثر',
    'Flat 50 EGP off on orders 200+ EGP',
    'fixed',
    50,
    200,
    50
  );

  const updateStoreMedia = db.prepare(`
    UPDATE stores
    SET cover_url = ?, badge_ar = ?, badge_en = ?, review_count = ?
    WHERE id = ? AND (cover_url = '' OR cover_url IS NULL)
  `);
  for (const [storeId, media] of Object.entries(STORE_MEDIA_BACKFILL)) {
    updateStoreMedia.run(
      media.coverUrl,
      media.badgeAr,
      media.badgeEn,
      media.reviewCount,
      storeId
    );
  }

  const updateProductMedia = db.prepare(`
    UPDATE products
    SET image_url = ?, popular = ?
    WHERE id = ? AND (image_url = '' OR image_url IS NULL)
  `);
  for (const [productId, media] of Object.entries(PRODUCT_MEDIA_BACKFILL)) {
    updateProductMedia.run(media.imageUrl, media.popular, productId);
  }
}

function seedInitialEntities(db: CartoDb): void {
  const now = new Date().toISOString();
  const demoPasswordHash = hashPassword('carto123');
  const baseLat = DEFAULT_CAIRO_CENTER.lat;
  const baseLng = DEFAULT_CAIRO_CENTER.lng;

  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (id, email, password_hash, name, phone, role, lang, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run(
    'user-customer-1',
    'customer@carto.app',
    demoPasswordHash,
    'أحمد محمود',
    '+201001234567',
    'customer',
    'ar',
    now
  );
  insertUser.run(
    'user-driver-1',
    'driver1@carto.app',
    demoPasswordHash,
    'كريم السريع',
    '+201012223331',
    'driver',
    'ar',
    now
  );
  insertUser.run(
    'user-driver-2',
    'driver2@carto.app',
    demoPasswordHash,
    'محمود طارق',
    '+201012223332',
    'driver',
    'ar',
    now
  );
  insertUser.run(
    'user-driver-3',
    'driver3@carto.app',
    demoPasswordHash,
    'يوسف علي',
    '+201012223333',
    'driver',
    'ar',
    now
  );
  insertUser.run(
    'user-admin-1',
    'admin@carto.app',
    demoPasswordHash,
    'إدارة Carto',
    '+201099990000',
    'admin',
    'ar',
    now
  );

  const insertAddress = db.prepare(`
    INSERT INTO saved_addresses (
      id, user_id, label, address_text, lat, lng, is_default, building, floor, apartment, landmark
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertAddress.run(
    'addr-1',
    'user-customer-1',
    'المنزل',
    'وسط البلد - شارع طلعت حرب، القاهرة',
    baseLat,
    baseLng,
    1,
    '14',
    '4',
    '12',
    'بجوار ميدان طلعت حرب'
  );
  insertAddress.run(
    'addr-2',
    'user-customer-1',
    'العمل',
    'الزمالك - شارع 26 يوليو، القاهرة',
    baseLat + 0.015,
    baseLng - 0.013,
    0,
    '28',
    '2',
    '5',
    'أمام ساقية الصاوي'
  );

  db.prepare(`
    INSERT INTO user_preferences (
      user_id, favorite_categories_json, preferred_tags_json, price_tier, delivery_priority, dietary_notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'user-customer-1',
    JSON.stringify(['restaurant', 'supermarket']),
    JSON.stringify(['healthy', 'grill', 'coffee']),
    'balanced',
    'fastest',
    'أفضل الأكل الطازج قليل الدسم مع توصيل سريع',
    now
  );

  const insertDriver = db.prepare(`
    INSERT INTO drivers (
      user_id, vehicle_type, plate_number, is_online, is_available, lat, lng,
      heading, speed_kmh, rating, completed_trips, total_earnings, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertDriver.run(
    'user-driver-1',
    'motorcycle',
    'ق ب س 4821',
    1,
    1,
    baseLat + DRIVER_OFFSETS[0].dLat,
    baseLng + DRIVER_OFFSETS[0].dLng,
    45,
    24,
    4.92,
    148,
    4280,
    now
  );
  insertDriver.run(
    'user-driver-2',
    'car',
    'ط ن ر 9034',
    1,
    1,
    baseLat + DRIVER_OFFSETS[1].dLat,
    baseLng + DRIVER_OFFSETS[1].dLng,
    180,
    18,
    4.81,
    210,
    7650,
    now
  );
  insertDriver.run(
    'user-driver-3',
    'bicycle',
    'BIKE-107',
    1,
    1,
    baseLat + DRIVER_OFFSETS[2].dLat,
    baseLng + DRIVER_OFFSETS[2].dLng,
    300,
    12,
    4.75,
    64,
    1520,
    now
  );

  const stores = [
    {
      id: 'store-nile-grill',
      nameAr: 'مشويات النيل الذهبي',
      nameEn: 'Golden Nile Grill',
      descAr: 'مشويات طازجة على الفحم ووجبات سريعة عالية البروتين',
      descEn: 'Charcoal grilled specialties and high-protein fast meals',
      category: 'restaurant',
      offset: STORE_OFFSETS[0],
      addrAr: '14 شارع قصر النيل، وسط البلد',
      addrEn: '14 Kasr El Nil St, Downtown',
      rating: 4.8,
      prep: 18,
      fee: 15,
      emoji: '🔥',
      tags: ['grill', 'healthy', 'spicy', 'family'],
    },
    {
      id: 'store-green-bowl',
      nameAr: 'جرين بول الصحي',
      nameEn: 'Green Bowl Kitchen',
      descAr: 'أطباق صحية، سلطات طازجة، ووجبات دايت متوازنة',
      descEn: 'Healthy bowls, fresh salads, and balanced fitness meals',
      category: 'restaurant',
      offset: STORE_OFFSETS[1],
      addrAr: '8 شارع هدى شعراوي، التحرير',
      addrEn: '8 Hoda Shaarawy St, Tahrir',
      rating: 4.9,
      prep: 12,
      fee: 14,
      emoji: '🥗',
      tags: ['healthy', 'organic', 'fast', 'budget'],
    },
    {
      id: 'store-carto-mart',
      nameAr: 'كارتو مارت السريع',
      nameEn: 'Carto Express Mart',
      descAr: 'كل مقاضي البيت اليومية ومنتجات الألبان والمخبوزات في دقائق',
      descEn: 'Daily groceries, dairy, bakery, and household essentials in minutes',
      category: 'supermarket',
      offset: STORE_OFFSETS[2],
      addrAr: '22 شارع رمسيس، وسط القاهرة',
      addrEn: '22 Ramses St, Central Cairo',
      rating: 4.7,
      prep: 10,
      fee: 12,
      emoji: '🛒',
      tags: ['daily', 'budget', 'fast', 'family'],
    },
    {
      id: 'store-fresh-basket',
      nameAr: 'سلة الطبيعة أورجانيك',
      nameEn: 'Nature Basket Organic',
      descAr: 'فواكه وخضروات أورجانيك ومنتجات صحية منتقاة بعناية',
      descEn: 'Curated organic produce, healthy snacks, and artisan pantry items',
      category: 'supermarket',
      offset: STORE_OFFSETS[3],
      addrAr: '5 شارع النباتات، جاردن سيتي',
      addrEn: '5 El Nabatat St, Garden City',
      rating: 4.85,
      prep: 12,
      fee: 16,
      emoji: '🥬',
      tags: ['organic', 'healthy', 'premium', 'daily'],
    },
    {
      id: 'store-shifa-pharma',
      nameAr: 'صيدلية الشفاء 24/7',
      nameEn: 'Al-Shifa Pharmacy 24/7',
      descAr: 'أدوية، مسكنات، فيتامينات ومنتجات عناية طبية بتوصيل فوري',
      descEn: 'Medicines, pain relief, vitamins, and urgent medical care items',
      category: 'pharmacy',
      offset: STORE_OFFSETS[4],
      addrAr: '19 ميدان باب اللوق، القاهرة',
      addrEn: '19 Bab El Louk Sq, Cairo',
      rating: 4.95,
      prep: 7,
      fee: 12,
      emoji: '💊',
      tags: ['medicine', 'fast', 'daily'],
    },
    {
      id: 'store-care-plus',
      nameAr: 'كير بلس للعناية والجمال',
      nameEn: 'CarePlus Wellness',
      descAr: 'فيتامينات، عناية بالبشرة، ومستلزمات طبية يومية',
      descEn: 'Supplements, skincare, and everyday wellness pharmacy essentials',
      category: 'pharmacy',
      offset: STORE_OFFSETS[5],
      addrAr: '31 شارع القصر العيني، القاهرة',
      addrEn: '31 Kasr El Ainy St, Cairo',
      rating: 4.75,
      prep: 9,
      fee: 14,
      emoji: '🩺',
      tags: ['medicine', 'healthy', 'premium'],
    },
    {
      id: 'store-bean-craft',
      nameAr: 'بين كرافت للقهوة والحلويات',
      nameEn: 'BeanCraft Coffee & Bakery',
      descAr: 'قهوة مختصة طازجة، مشروبات باردة، وحلويات فرنسية',
      descEn: 'Specialty roasted coffee, iced drinks, and artisan pastries',
      category: 'general',
      offset: STORE_OFFSETS[6],
      addrAr: '11 شارع الشواربي، وسط البلد',
      addrEn: '11 El Shawarby St, Downtown',
      rating: 4.88,
      prep: 10,
      fee: 13,
      emoji: '☕',
      tags: ['coffee', 'sweet', 'fast', 'premium'],
    },
    {
      id: 'store-quick-tech',
      nameAr: 'كويك تك للإكسسوارات',
      nameEn: 'QuickTech Essentials',
      descAr: 'شواحن، كابلات، سماعات وإكسسوارات الموبايل السريعة',
      descEn: 'Fast chargers, cables, earbuds, and everyday mobile accessories',
      category: 'general',
      offset: STORE_OFFSETS[7],
      addrAr: '40 شارع عبد الخالق ثروت',
      addrEn: '40 Abdel Khalek Tharwat St',
      rating: 4.65,
      prep: 8,
      fee: 15,
      emoji: '🔌',
      tags: ['fast', 'daily', 'budget'],
    },
  ];

  const insertStore = db.prepare(`
    INSERT INTO stores (
      id, name_ar, name_en, description_ar, description_en, category, lat, lng,
      address_ar, address_en, rating, prep_minutes, delivery_fee_base, image_emoji, tags_json, is_open
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  for (const s of stores) {
    insertStore.run(
      s.id,
      s.nameAr,
      s.nameEn,
      s.descAr,
      s.descEn,
      s.category,
      baseLat + s.offset.dLat,
      baseLng + s.offset.dLng,
      s.addrAr,
      s.addrEn,
      s.rating,
      s.prep,
      s.fee,
      s.emoji,
      JSON.stringify(s.tags)
    );
  }

  const products = [
    ['prod-1', 'store-nile-grill', 'شيش طاووق مشوي على الفحم', 'Charcoal Shish Tawook Meal', 'صدور دجاج متبلة مع أرز بسمتي وسلطة خضراء', 'Marinated chicken skewers with basmati rice & green salad', 185, 'restaurant', ['grill', 'healthy', 'fast'], '🍗', 4.9, 0.7],
    ['prod-2', 'store-nile-grill', 'كفتة حاتي مشوية مع طحينة', 'Grilled Kofta Platter', 'كفتة لحم بلدي مشوية مع خبز سخن وسلطة طحينة', 'Charcoal kofta with warm pita bread and tahini dip', 220, 'restaurant', ['grill', 'spicy', 'premium'], '🥩', 4.8, 0.8],
    ['prod-3', 'store-nile-grill', 'بوكس مشويات عائلي', 'Family Grill Feast Box', 'تشكيلة مشويات تكفي 4 أفراد مع مقبلات', 'Mixed grill platter for 4 with appetizers and rice', 640, 'restaurant', ['grill', 'family', 'premium'], '🍖', 4.9, 2.8],
    ['prod-4', 'store-nile-grill', 'ساندوتش شاورما حار سريع', 'Spicy Shawarma Wrap', 'شاورما دجاج بالثومية والهالبينو السريع', 'Quick chicken shawarma wrap with garlic sauce & jalapeno', 95, 'restaurant', ['spicy', 'fast', 'budget'], '🌯', 4.7, 0.4],
    ['prod-5', 'store-green-bowl', 'سلطة سيزر دجاج مشوي صحية', 'Healthy Grilled Chicken Caesar', 'خس مقرمش مع دجاج مشوي وصوص لايت', 'Crisp romaine, grilled chicken breast, light dressing', 145, 'restaurant', ['healthy', 'grill', 'fast'], '🥗', 4.9, 0.5],
    ['prod-6', 'store-green-bowl', 'بول السلمون والأفوكادو', 'Salmon Avocado Power Bowl', 'كينوا، سلمون مشوي، أفوكادو وخضار سوتيه', 'Quinoa, seared salmon, avocado & roasted veggies', 240, 'restaurant', ['healthy', 'organic', 'premium'], '🥑', 4.95, 0.6],
    ['prod-7', 'store-green-bowl', 'سموزي أخضر ديتوكس', 'Green Detox Smoothie', 'سبانخ، تفاح أخضر، أناناس وزنجبيل طازج', 'Spinach, green apple, pineapple and fresh ginger', 75, 'restaurant', ['healthy', 'organic', 'budget'], '🥤', 4.8, 0.4],
    ['prod-8', 'store-green-bowl', 'راب تونة بروتين', 'Protein Tuna Wrap', 'تونة لايت في خبز تورتيلا أسمر', 'Light tuna in whole-wheat wrap with crisp greens', 110, 'restaurant', ['healthy', 'fast', 'budget'], '🥙', 4.7, 0.4],
    ['prod-9', 'store-carto-mart', 'حليب طازج كامل الدسم 1 لتر', 'Fresh Whole Milk 1L', 'عبوة حليب مزارع طازج مبستر', 'Pasteurized fresh farm milk 1 liter bottle', 48, 'supermarket', ['daily', 'budget', 'fast'], '🥛', 4.8, 1.0],
    ['prod-10', 'store-carto-mart', 'كرتونة بيض أبيض 30 بيضة', 'Farm Eggs Carton (30 pcs)', 'بيض مزارع طازج كبير الحجم', 'Fresh large farm eggs 30-count tray', 165, 'supermarket', ['daily', 'family', 'healthy'], '🥚', 4.7, 1.9],
    ['prod-11', 'store-carto-mart', 'باقة فطار متكاملة', 'Complete Breakfast Pack', 'جبنة فيتا، عيش توست، مربى وزبدة', 'Feta cheese, sliced toast bread, jam & butter', 135, 'supermarket', ['daily', 'fast', 'budget'], '🥐', 4.8, 1.2],
    ['prod-12', 'store-carto-mart', 'كرتونة مياه معدنية (12 زجاجة)', 'Mineral Water Pack (12x600ml)', 'مياه شرب طبيعية نقية للحجم العائلي', 'Natural spring water family pack', 85, 'supermarket', ['daily', 'family', 'budget'], '💧', 4.9, 7.2],
    ['prod-13', 'store-fresh-basket', 'سلة فواكه أورجانيك موسمية', 'Seasonal Organic Fruit Box', 'تفاح، موز، فراولة وبرتقال طازج', 'Fresh organic apples, bananas, strawberries & oranges', 195, 'supermarket', ['organic', 'healthy', 'family'], '🍓', 4.9, 2.5],
    ['prod-14', 'store-fresh-basket', 'عسل نحل جبلي طبيعي 500 جم', 'Pure Mountain Honey 500g', 'عسل نحل طبيعي غير معالج', 'Raw unfiltered natural honey jar', 260, 'supermarket', ['organic', 'healthy', 'sweet', 'premium'], '🍯', 4.95, 0.7],
    ['prod-15', 'store-fresh-basket', 'خبز ساوردو أرتيزان', 'Artisan Sourdough Loaf', 'خبز مخبوز يومياً بالخميرة الطبيعية', 'Daily baked natural fermentation sourdough bread', 75, 'supermarket', ['organic', 'daily', 'healthy'], '🍞', 4.8, 0.6],
    ['prod-16', 'store-fresh-basket', 'مكسرات نيئة مشكلة صحية', 'Raw Healthy Mixed Nuts 250g', 'لوز، عين جمل وكاجو بدون ملح', 'Unsalted raw almonds, walnuts and cashews', 180, 'supermarket', ['healthy', 'organic', 'premium'], '🥜', 4.85, 0.3],
    ['prod-17', 'store-shifa-pharma', 'مسكن للصداع وخافض حرارة (24 قرص)', 'Fast Pain & Fever Relief (24 tabs)', 'باراسيتامول سريع المفعول للصداع والحرارة', 'Fast-acting paracetamol tablets for headache & fever', 55, 'pharmacy', ['medicine', 'fast', 'budget'], '💊', 4.9, 0.1],
    ['prod-18', 'store-shifa-pharma', 'فيتامين سي + زنك فوار', 'Vitamin C + Zinc Effervescent', 'لدعم المناعة اليومية بنكهة البرتقال', 'Daily immunity booster orange effervescent tablets', 120, 'pharmacy', ['medicine', 'healthy', 'daily'], '🍊', 4.85, 0.2],
    ['prod-19', 'store-shifa-pharma', 'حقيبة إسعافات أولية كاملة', 'Complete First Aid Kit', 'ضمادات، مطهر جروح، لاصق طبي ومقص', 'Bandages, antiseptic solution, medical tape & gauze', 175, 'pharmacy', ['medicine', 'family', 'daily'], '🩹', 4.9, 0.6],
    ['prod-20', 'store-shifa-pharma', 'محلول معالجة الجفاف والترطيب', 'Hydration & Electrolyte Sachets', 'أكياس أملاح ترطيب سريعة المفعول', 'Fast oral rehydration electrolyte sachets', 65, 'pharmacy', ['medicine', 'fast', 'budget'], '💧', 4.8, 0.15],
    ['prod-21', 'store-care-plus', 'واقي شمس SPF 50+ للبشرة الحساسة', 'Sunscreen Gel SPF 50+', 'حماية عالية بدون لمعان مقاوم للماء', 'High protection matte water-resistant sunscreen', 340, 'pharmacy', ['medicine', 'premium', 'healthy'], '🧴', 4.85, 0.2],
    ['prod-22', 'store-care-plus', 'أوميجا 3 لصحة القلب والتركيز', 'Omega-3 Fish Oil Capsules', '60 كبسولة نقية عالية التركيز', '60 ultra-pure high-potency fish oil capsules', 290, 'pharmacy', ['medicine', 'healthy', 'premium'], '🐟', 4.9, 0.25],
    ['prod-23', 'store-care-plus', 'معقم يدين بالصبار 250 مل', 'Aloe Hand Sanitizer 250ml', 'معقم لطيف مرطب للبشرة', 'Moisturizing alcohol hand sanitizer with aloe', 60, 'pharmacy', ['medicine', 'daily', 'budget'], '🧼', 4.7, 0.3],
    ['prod-24', 'store-bean-craft', 'سبانش لاتيه مثلج', 'Iced Spanish Latte', 'إسبريسو دبل شوت مع حليب مكثف وثلج', 'Double espresso shot over cold milk & sweet cream', 85, 'general', ['coffee', 'sweet', 'fast'], '🧋', 4.9, 0.45],
    ['prod-25', 'store-bean-craft', 'أمريكانو ساخن كلاسيك', 'Hot Classic Americano', 'بن أرابيكا محمص طازج بدون سكر', 'Freshly roasted 100% Arabica black coffee', 60, 'general', ['coffee', 'healthy', 'budget', 'fast'], '☕', 4.85, 0.35],
    ['prod-26', 'store-bean-craft', 'تشيز كيك توت أزرق', 'Blueberry Cheesecake Slice', 'تشيز كيك كريمي بصوص التوت الطازج', 'Creamy baked cheesecake topped with blueberry compote', 115, 'general', ['sweet', 'coffee', 'premium'], '🍰', 4.9, 0.3],
    ['prod-27', 'store-quick-tech', 'كابل شحن سريع USB-C (2 متر)', 'Fast Charge USB-C Cable 2m', 'كابل مجدول يدعم الشحن السريع 65 وات', 'Braided durable 65W fast charging USB-C cable', 160, 'general', ['fast', 'daily', 'budget'], '🔌', 4.7, 0.15],
    ['prod-28', 'store-quick-tech', 'باور بانك 10000mAh نحيف', 'Slim Power Bank 10,000mAh', 'شاحن متنقل بشحن سريع ومخرجين', 'Compact dual-port fast portable charger', 590, 'general', ['fast', 'premium', 'daily'], '🔋', 4.8, 0.35],
  ] as const;

  const insertProduct = db.prepare(`
    INSERT INTO products (
      id, store_id, name_ar, name_en, description_ar, description_en, price,
      category, tags_json, image_emoji, rating, is_available, weight_kg
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  for (const p of products) {
    insertProduct.run(
      p[0],
      p[1],
      p[2],
      p[3],
      p[4],
      p[5],
      p[6],
      p[7],
      JSON.stringify(p[8]),
      p[9],
      p[10],
      p[11]
    );
  }
}
