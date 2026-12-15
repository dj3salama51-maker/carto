import crypto from 'node:crypto';
import { Router } from 'express';
import type { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import type {
  DispatchScoreInfo,
  ExecutiveAnalytics,
  OrderItem,
  PaymentMethod,
  StoreCategory,
  SystemMetrics,
} from '@carto/shared';
import { hashPassword, requireAuth, requireRole } from '../../core/auth.js';
import {
  exportDatabaseBackup,
  restoreDatabaseBackup,
  type CartoBackupPayload,
} from '../../core/db/backup.js';
import type { CartoDb } from '../../core/db/database.js';
import type { SnapshotSyncManager } from '../../core/db/pgSync.js';
import { purgeDemoData } from '../../core/db/seed.js';
import type { EventBus } from '../../core/events.js';
import type { AIService } from '../ai/ai.service.js';
import {
  mapProductRow,
  mapStoreRow,
  type ProductRow,
  type StoreRow,
} from '../catalog/catalog.routes.js';
import type { GeoService } from '../geo/geo.service.js';

const createStoreSchema = z.object({
  nameAr: z.string().min(2),
  nameEn: z.string().min(2),
  descriptionAr: z.string().min(2).default('متجر مضاف حديثاً على منصة Carto'),
  descriptionEn: z.string().min(2).default('Newly added Carto partner store'),
  category: z.enum(['restaurant', 'supermarket', 'pharmacy', 'general']),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  addressAr: z.string().min(2),
  addressEn: z.string().min(2),
  prepMinutes: z.number().int().min(1).max(120).default(15),
  deliveryFeeBase: z.number().min(0).max(200).default(15),
  imageEmoji: z.string().min(1).max(8).default('🏪'),
  coverUrl: z.string().max(500).default(''),
  badgeAr: z.string().max(60).default(''),
  badgeEn: z.string().max(60).default(''),
  tags: z.array(z.string()).default(['daily']),
  isOpen: z.boolean().default(true),
});

const updateStoreSchema = createStoreSchema.partial();

const createProductSchema = z.object({
  storeId: z.string().min(1),
  nameAr: z.string().min(2),
  nameEn: z.string().min(2),
  descriptionAr: z.string().min(1).default('منتج طازج من المتجر'),
  descriptionEn: z.string().min(1).default('Fresh store item'),
  price: z.number().min(1).max(100000),
  tags: z.array(z.string()).default(['daily']),
  imageEmoji: z.string().min(1).max(8).default('📦'),
  imageUrl: z.string().max(500).default(''),
  popular: z.boolean().default(false),
  isAvailable: z.boolean().default(true),
  weightKg: z.number().min(0.05).max(100).default(0.5),
});

const updateProductSchema = createProductSchema.partial();

const createDriverSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(4),
  phone: z.string().min(5).default('+201000000000'),
  vehicleType: z.enum(['motorcycle', 'car', 'bicycle']).default('motorcycle'),
  plateNumber: z.string().min(2).max(30),
  lat: z.number().min(-90).max(90).default(30.0444),
  lng: z.number().min(-180).max(180).default(31.2357),
  isOnline: z.boolean().default(true),
});

const updateDriverSchema = z.object({
  name: z.string().min(2).optional(),
  email: z.string().email().optional(),
  password: z.string().min(4).optional(),
  phone: z.string().min(5).optional(),
  vehicleType: z.enum(['motorcycle', 'car', 'bicycle']).optional(),
  plateNumber: z.string().min(2).max(30).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  isOnline: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  rating: z.number().min(1).max(5).optional(),
});

const createMerchantAccountSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  phone: z.string().min(5).default('+201000000000'),
  storeId: z.string().min(1),
});

export function createAdminRouter(
  db: CartoDb,
  aiService: AIService,
  io: SocketIOServer,
  geoService: GeoService,
  events: EventBus,
  snapshotManager?: SnapshotSyncManager
): Router {
  const router = Router();

  router.get(
    '/admin/metrics',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      // Pure SQL aggregate metrics (scales to millions of orders without loading rows into JS)
      const orderAgg = db
        .prepare(`
          SELECT
            COUNT(*) AS total_orders,
            SUM(CASE WHEN status NOT IN ('delivered', 'cancelled') THEN 1 ELSE 0 END) AS active_orders,
            SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered_orders,
            SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_orders,
            COALESCE(SUM(CASE WHEN status = 'delivered' THEN total ELSE 0 END), 0) AS total_revenue
          FROM orders
        `)
        .get() as {
        total_orders: number;
        active_orders: number | null;
        delivered_orders: number | null;
        cancelled_orders: number | null;
        total_revenue: number;
      };

      const dispatchSamples = db
        .prepare(
          'SELECT dispatch_score_json FROM orders WHERE dispatch_score_json IS NOT NULL ORDER BY created_at DESC LIMIT 200'
        )
        .all() as unknown as Array<{ dispatch_score_json: string }>;

      let dispatchDistSum = 0;
      let dispatchDistCount = 0;
      for (const row of dispatchSamples) {
        try {
          const parsed = JSON.parse(row.dispatch_score_json) as DispatchScoreInfo;
          dispatchDistSum += parsed.distanceToStoreKm;
          dispatchDistCount += 1;
        } catch {
          // ignore malformed JSON
        }
      }

      const driverStats = db
        .prepare(
          'SELECT COUNT(*) AS total, SUM(is_online) AS online_count, SUM(CASE WHEN is_online = 1 AND is_available = 1 THEN 1 ELSE 0 END) AS avail_count FROM drivers'
        )
        .get() as {
        total: number;
        online_count: number | null;
        avail_count: number | null;
      };

      const storeCount = (
        db.prepare('SELECT COUNT(*) AS count FROM stores').get() as { count: number }
      ).count;

      const productCount = (
        db.prepare('SELECT COUNT(*) AS count FROM products').get() as { count: number }
      ).count;

      const activeZones = (
        db
          .prepare('SELECT COUNT(*) AS count FROM delivery_zones WHERE is_active = 1')
          .get() as { count: number }
      ).count;

      const pendingPayouts = (
        db
          .prepare("SELECT COUNT(*) AS count FROM driver_payouts WHERE status = 'pending'")
          .get() as { count: number }
      ).count;

      const pendingTopups = (
        db
          .prepare("SELECT COUNT(*) AS count FROM wallet_topup_requests WHERE status = 'pending'")
          .get() as { count: number }
      ).count;

      const aiStatus = aiService.getStatus();

      const metrics: SystemMetrics = {
        totalOrders: orderAgg.total_orders ?? 0,
        activeOrders: orderAgg.active_orders ?? 0,
        deliveredOrders: orderAgg.delivered_orders ?? 0,
        cancelledOrders: orderAgg.cancelled_orders ?? 0,
        totalRevenue: Math.round((orderAgg.total_revenue ?? 0) * 100) / 100,
        onlineDrivers: driverStats.online_count ?? 0,
        availableDrivers: driverStats.avail_count ?? 0,
        totalDrivers: driverStats.total,
        totalStores: storeCount,
        totalProducts: productCount,
        avgDispatchDistanceKm:
          dispatchDistCount > 0
            ? Math.round((dispatchDistSum / dispatchDistCount) * 100) / 100
            : 0,
        aiProvider: aiStatus.activeProvider,
        geminiConfigured: aiStatus.geminiConfigured,
        groqConfigured: aiStatus.groqConfigured,
        openaiConfigured: aiStatus.openaiConfigured,
        activeAiKeys: aiStatus.activeAiKeys,
        connectedSockets: io.engine.clientsCount,
        activeZones,
        pendingPayouts,
        pendingTopups,
        phase: 4,
        persistence: snapshotManager?.getStatus(),
      };

      res.json({ metrics });
    }
  );

  router.get(
    '/admin/analytics',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      const storeRows = db
        .prepare('SELECT id, name_ar, name_en, category FROM stores')
        .all() as unknown as Array<{
        id: string;
        name_ar: string;
        name_en: string;
        category: StoreCategory;
      }>;
      const storeMap = new Map(storeRows.map((s) => [s.id, s]));

      const orders = db
        .prepare('SELECT store_id, status, total, payment_method, items_json FROM orders')
        .all() as unknown as Array<{
        store_id: string;
        status: string;
        total: number;
        payment_method: PaymentMethod;
        items_json: string;
      }>;

      const byStore = new Map<
        string,
        { storeId: string; nameAr: string; nameEn: string; revenue: number; ordersCount: number }
      >();
      const byCategory = new Map<
        StoreCategory,
        { category: StoreCategory; revenue: number; ordersCount: number }
      >();
      const byPayment = new Map<
        PaymentMethod,
        { method: PaymentMethod; revenue: number; ordersCount: number }
      >();
      const byProduct = new Map<
        string,
        { productId: string; nameAr: string; nameEn: string; unitsSold: number; revenue: number }
      >();

      let totalRevenue = 0;
      let deliveredOrders = 0;

      for (const o of orders) {
        if (o.status === 'cancelled') continue;
        if (o.status === 'delivered') deliveredOrders += 1;
        totalRevenue += o.total;

        const st = storeMap.get(o.store_id);
        if (st) {
          const prevS = byStore.get(st.id) ?? {
            storeId: st.id,
            nameAr: st.name_ar,
            nameEn: st.name_en,
            revenue: 0,
            ordersCount: 0,
          };
          prevS.revenue = Math.round((prevS.revenue + o.total) * 100) / 100;
          prevS.ordersCount += 1;
          byStore.set(st.id, prevS);

          const prevC = byCategory.get(st.category) ?? {
            category: st.category,
            revenue: 0,
            ordersCount: 0,
          };
          prevC.revenue = Math.round((prevC.revenue + o.total) * 100) / 100;
          prevC.ordersCount += 1;
          byCategory.set(st.category, prevC);
        }

        const method = o.payment_method || 'cash';
        const prevP = byPayment.get(method) ?? {
          method,
          revenue: 0,
          ordersCount: 0,
        };
        prevP.revenue = Math.round((prevP.revenue + o.total) * 100) / 100;
        prevP.ordersCount += 1;
        byPayment.set(method, prevP);

        try {
          const items = JSON.parse(o.items_json) as OrderItem[];
          for (const item of items) {
            const prevProd = byProduct.get(item.productId) ?? {
              productId: item.productId,
              nameAr: item.nameAr,
              nameEn: item.nameEn,
              unitsSold: 0,
              revenue: 0,
            };
            prevProd.unitsSold += item.quantity;
            prevProd.revenue =
              Math.round((prevProd.revenue + item.price * item.quantity) * 100) / 100;
            byProduct.set(item.productId, prevProd);
          }
        } catch {
          // ignore malformed items JSON
        }
      }

      const driverLeaderboard = (
        db
          .prepare(`
            SELECT d.user_id, u.name, d.completed_trips, d.total_earnings, d.rating
            FROM drivers d
            JOIN users u ON d.user_id = u.id
            ORDER BY d.completed_trips DESC, d.rating DESC
            LIMIT 10
          `)
          .all() as unknown as Array<{
          user_id: string;
          name: string;
          completed_trips: number;
          total_earnings: number;
          rating: number;
        }>
      ).map((d) => ({
        userId: d.user_id,
        name: d.name,
        completedTrips: d.completed_trips,
        totalEarnings: Math.round(d.total_earnings * 100) / 100,
        rating: d.rating,
      }));

      const payoutStats = db
        .prepare(
          "SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total FROM driver_payouts WHERE status = 'pending'"
        )
        .get() as { count: number; total: number };

      const walletCirculation = (
        db.prepare('SELECT COALESCE(SUM(balance), 0) AS total FROM wallets').get() as {
          total: number;
        }
      ).total;

      const activeZonesCount = (
        db
          .prepare('SELECT COUNT(*) AS count FROM delivery_zones WHERE is_active = 1')
          .get() as { count: number }
      ).count;

      const analytics: ExecutiveAnalytics = {
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        totalOrders: orders.length,
        deliveredOrders,
        pendingPayoutsCount: payoutStats.count,
        pendingPayoutsAmount: Math.round((payoutStats.total || 0) * 100) / 100,
        totalWalletCirculation: Math.round((walletCirculation || 0) * 100) / 100,
        activeZonesCount,
        revenueByStore: Array.from(byStore.values())
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 8),
        revenueByCategory: Array.from(byCategory.values()).sort(
          (a, b) => b.revenue - a.revenue
        ),
        paymentBreakdown: Array.from(byPayment.values()),
        topProducts: Array.from(byProduct.values())
          .sort((a, b) => b.unitsSold - a.unitsSold)
          .slice(0, 5),
        driverLeaderboard,
      };

      res.json({ analytics });
    }
  );

  // ==================== STORES CRUD ====================

  router.post(
    '/admin/stores',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = createStoreSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid store payload', details: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const id = `store-${crypto.randomUUID().slice(0, 8)}`;

      db.prepare(`
        INSERT INTO stores (
          id, name_ar, name_en, description_ar, description_en, category,
          lat, lng, address_ar, address_en, rating, review_count, prep_minutes,
          delivery_fee_base, image_emoji, cover_url, badge_ar, badge_en, tags_json, is_open
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.8, 1, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        d.nameAr,
        d.nameEn,
        d.descriptionAr,
        d.descriptionEn,
        d.category,
        d.lat,
        d.lng,
        d.addressAr,
        d.addressEn,
        d.prepMinutes,
        d.deliveryFeeBase,
        d.imageEmoji,
        d.coverUrl,
        d.badgeAr,
        d.badgeEn,
        JSON.stringify(d.tags),
        d.isOpen ? 1 : 0
      );

      const row = db
        .prepare('SELECT * FROM stores WHERE id = ?')
        .get(id) as unknown as StoreRow;
      res.status(201).json({ store: mapStoreRow(row) });
    }
  );

  router.put(
    '/admin/stores/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const id = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM stores WHERE id = ?')
        .get(id) as StoreRow | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Store not found' });
        return;
      }

      const parsed = updateStoreSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid store update payload', details: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const nextCategory = d.category ?? existing.category;

      db.prepare(`
        UPDATE stores
        SET name_ar = ?, name_en = ?, description_ar = ?, description_en = ?,
            category = ?, lat = ?, lng = ?, address_ar = ?, address_en = ?,
            prep_minutes = ?, delivery_fee_base = ?, image_emoji = ?,
            cover_url = ?, badge_ar = ?, badge_en = ?, tags_json = ?, is_open = ?
        WHERE id = ?
      `).run(
        d.nameAr ?? existing.name_ar,
        d.nameEn ?? existing.name_en,
        d.descriptionAr ?? existing.description_ar,
        d.descriptionEn ?? existing.description_en,
        nextCategory,
        d.lat ?? existing.lat,
        d.lng ?? existing.lng,
        d.addressAr ?? existing.address_ar,
        d.addressEn ?? existing.address_en,
        d.prepMinutes ?? existing.prep_minutes,
        d.deliveryFeeBase ?? existing.delivery_fee_base,
        d.imageEmoji ?? existing.image_emoji,
        d.coverUrl ?? existing.cover_url ?? '',
        d.badgeAr ?? existing.badge_ar ?? '',
        d.badgeEn ?? existing.badge_en ?? '',
        d.tags ? JSON.stringify(d.tags) : existing.tags_json,
        d.isOpen !== undefined ? (d.isOpen ? 1 : 0) : existing.is_open,
        id
      );

      if (d.category && d.category !== existing.category) {
        db.prepare('UPDATE products SET category = ? WHERE store_id = ?').run(
          nextCategory,
          id
        );
      }

      const updated = db
        .prepare('SELECT * FROM stores WHERE id = ?')
        .get(id) as unknown as StoreRow;
      res.json({ store: mapStoreRow(updated) });
    }
  );

  router.delete(
    '/admin/stores/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const id = String(req.params.id);
      const existing = db
        .prepare('SELECT id FROM stores WHERE id = ?')
        .get(id) as { id: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Store not found' });
        return;
      }

      db.exec('BEGIN');
      try {
        // Free any drivers attached to active orders of this store
        const activeDriverRows = db
          .prepare(`
            SELECT DISTINCT driver_id FROM orders
            WHERE store_id = ? AND driver_id IS NOT NULL
              AND status IN ('assigned', 'accepted', 'preparing', 'picked_up', 'on_the_way')
          `)
          .all(id) as unknown as Array<{ driver_id: string }>;

        for (const r of activeDriverRows) {
          db.prepare('UPDATE drivers SET is_available = 1 WHERE user_id = ?').run(
            r.driver_id
          );
        }

        db.prepare('DELETE FROM orders WHERE store_id = ?').run(id);
        db.prepare(
          "DELETE FROM user_favorites WHERE target_type = 'store' AND target_id = ?"
        ).run(id);
        db.prepare(
          "DELETE FROM user_favorites WHERE target_type = 'product' AND target_id IN (SELECT id FROM products WHERE store_id = ?)"
        ).run(id);
        db.prepare('DELETE FROM stores WHERE id = ?').run(id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        res.status(500).json({ error: (err as Error).message });
        return;
      }

      res.json({ ok: true, id });
    }
  );

  // ==================== PRODUCTS / ITEMS CRUD ====================

  router.get(
    '/admin/products',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const storeId =
        typeof req.query.storeId === 'string' ? req.query.storeId.trim() : '';

      let sql = `
        SELECT p.*, s.name_ar AS store_name_ar, s.name_en AS store_name_en,
               s.lat AS store_lat, s.lng AS store_lng
        FROM products p
        JOIN stores s ON p.store_id = s.id
      `;
      const rows = storeId
        ? (db
            .prepare(`${sql} WHERE p.store_id = ? ORDER BY p.popular DESC, p.name_en ASC`)
            .all(storeId) as unknown as ProductRow[])
        : (db
            .prepare(`${sql} ORDER BY s.name_en ASC, p.popular DESC, p.name_en ASC`)
            .all() as unknown as ProductRow[]);

      res.json({ products: rows.map((row) => mapProductRow(row)) });
    }
  );

  router.post(
    '/admin/products',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = createProductSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid product payload', details: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const store = db
        .prepare('SELECT id, category FROM stores WHERE id = ?')
        .get(d.storeId) as { id: string; category: string } | undefined;
      if (!store) {
        res.status(404).json({ error: 'Target store not found' });
        return;
      }

      const id = `prod-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`
        INSERT INTO products (
          id, store_id, name_ar, name_en, description_ar, description_en,
          price, category, tags_json, image_emoji, image_url, popular,
          rating, is_available, weight_kg
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.8, ?, ?)
      `).run(
        id,
        d.storeId,
        d.nameAr,
        d.nameEn,
        d.descriptionAr,
        d.descriptionEn,
        d.price,
        store.category,
        JSON.stringify(d.tags),
        d.imageEmoji,
        d.imageUrl,
        d.popular ? 1 : 0,
        d.isAvailable ? 1 : 0,
        d.weightKg
      );

      const row = db
        .prepare(`
          SELECT p.*, s.name_ar AS store_name_ar, s.name_en AS store_name_en
          FROM products p JOIN stores s ON p.store_id = s.id
          WHERE p.id = ?
        `)
        .get(id) as unknown as ProductRow;
      res.status(201).json({ product: mapProductRow(row) });
    }
  );

  router.put(
    '/admin/products/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const id = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM products WHERE id = ?')
        .get(id) as ProductRow | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      const parsed = updateProductSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid product update payload', details: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const targetStoreId = d.storeId ?? existing.store_id;
      const store = db
        .prepare('SELECT id, category FROM stores WHERE id = ?')
        .get(targetStoreId) as { id: string; category: string } | undefined;
      if (!store) {
        res.status(404).json({ error: 'Target store not found' });
        return;
      }

      db.prepare(`
        UPDATE products
        SET store_id = ?, name_ar = ?, name_en = ?, description_ar = ?, description_en = ?,
            price = ?, category = ?, tags_json = ?, image_emoji = ?, image_url = ?,
            popular = ?, is_available = ?, weight_kg = ?
        WHERE id = ?
      `).run(
        targetStoreId,
        d.nameAr ?? existing.name_ar,
        d.nameEn ?? existing.name_en,
        d.descriptionAr ?? existing.description_ar,
        d.descriptionEn ?? existing.description_en,
        d.price ?? existing.price,
        store.category,
        d.tags ? JSON.stringify(d.tags) : existing.tags_json,
        d.imageEmoji ?? existing.image_emoji,
        d.imageUrl ?? existing.image_url ?? '',
        d.popular !== undefined ? (d.popular ? 1 : 0) : existing.popular ?? 0,
        d.isAvailable !== undefined ? (d.isAvailable ? 1 : 0) : existing.is_available,
        d.weightKg ?? existing.weight_kg,
        id
      );

      const updated = db
        .prepare(`
          SELECT p.*, s.name_ar AS store_name_ar, s.name_en AS store_name_en
          FROM products p JOIN stores s ON p.store_id = s.id
          WHERE p.id = ?
        `)
        .get(id) as unknown as ProductRow;
      res.json({ product: mapProductRow(updated) });
    }
  );

  router.delete(
    '/admin/products/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const id = String(req.params.id);
      const existing = db
        .prepare('SELECT id FROM products WHERE id = ?')
        .get(id) as { id: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      db.prepare(
        "DELETE FROM user_favorites WHERE target_type = 'product' AND target_id = ?"
      ).run(id);
      db.prepare('DELETE FROM products WHERE id = ?').run(id);

      res.json({ ok: true, id });
    }
  );

  // ==================== DELIVERY DRIVERS CRUD ====================

  router.post(
    '/admin/drivers',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = createDriverSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid driver payload', details: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const email = d.email.toLowerCase().trim();
      const exists = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(email);
      if (exists) {
        res.status(409).json({ error: 'Email already registered' });
        return;
      }

      const id = `user-driver-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const passwordHash = hashPassword(d.password);

      db.exec('BEGIN');
      try {
        db.prepare(`
          INSERT INTO users (id, email, password_hash, name, phone, role, lang, created_at)
          VALUES (?, ?, ?, ?, ?, 'driver', 'ar', ?)
        `).run(id, email, passwordHash, d.name, d.phone, now);

        db.prepare(`
          INSERT INTO drivers (
            user_id, vehicle_type, plate_number, is_online, is_available,
            lat, lng, heading, speed_kmh, rating, completed_trips, total_earnings, updated_at
          ) VALUES (?, ?, ?, ?, 1, ?, ?, 0, 0, 5.0, 0, 0, ?)
        `).run(
          id,
          d.vehicleType,
          d.plateNumber,
          d.isOnline ? 1 : 0,
          d.lat,
          d.lng,
          now
        );
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        res.status(500).json({ error: (err as Error).message });
        return;
      }

      const profile = geoService.getDriverProfile(id)!;
      events.emit('driver:status', { driver: profile });
      res.status(201).json({ driver: profile });
    }
  );

  router.put(
    '/admin/drivers/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const id = String(req.params.id);
      const current = geoService.getDriverProfile(id);
      if (!current) {
        res.status(404).json({ error: 'Driver not found' });
        return;
      }

      const parsed = updateDriverSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid driver update payload', details: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const nextEmail = d.email ? d.email.toLowerCase().trim() : current.email;
      if (nextEmail !== current.email) {
        const dup = db
          .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
          .get(nextEmail, id);
        if (dup) {
          res.status(409).json({ error: 'Email already used by another account' });
          return;
        }
      }

      const now = new Date().toISOString();
      db.exec('BEGIN');
      try {
        db.prepare(
          'UPDATE users SET name = ?, phone = ?, email = ? WHERE id = ?'
        ).run(
          d.name ?? current.name,
          d.phone ?? current.phone,
          nextEmail,
          id
        );

        if (d.password) {
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
            hashPassword(d.password),
            id
          );
        }

        db.prepare(`
          UPDATE drivers
          SET vehicle_type = ?, plate_number = ?, is_online = ?, is_available = ?,
              lat = ?, lng = ?, rating = ?, updated_at = ?
          WHERE user_id = ?
        `).run(
          d.vehicleType ?? current.vehicleType,
          d.plateNumber ?? current.plateNumber,
          d.isOnline !== undefined ? (d.isOnline ? 1 : 0) : current.isOnline ? 1 : 0,
          d.isAvailable !== undefined
            ? d.isAvailable
              ? 1
              : 0
            : current.isAvailable
            ? 1
            : 0,
          d.lat ?? current.lat,
          d.lng ?? current.lng,
          d.rating ?? current.rating,
          now,
          id
        );
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        res.status(500).json({ error: (err as Error).message });
        return;
      }

      const updated = geoService.getDriverProfile(id)!;
      events.emit('driver:status', { driver: updated });
      if (d.lat !== undefined || d.lng !== undefined) {
        events.emit('driver:location', {
          driverId: id,
          lat: updated.lat,
          lng: updated.lng,
          heading: updated.heading,
          speedKmh: updated.speedKmh,
          updatedAt: updated.updatedAt,
        });
      }

      res.json({ driver: updated });
    }
  );

  router.delete(
    '/admin/drivers/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const id = String(req.params.id);
      const current = geoService.getDriverProfile(id);
      if (!current) {
        res.status(404).json({ error: 'Driver not found' });
        return;
      }

      db.exec('BEGIN');
      try {
        // Re-queue active orders assigned to this driver
        db.prepare(`
          UPDATE orders
          SET driver_id = NULL, status = 'pending', dispatch_score_json = NULL
          WHERE driver_id = ?
            AND status IN ('assigned', 'accepted', 'preparing', 'picked_up', 'on_the_way')
        `).run(id);

        // Detach from completed/cancelled order history and reviews
        db.prepare('UPDATE orders SET driver_id = NULL WHERE driver_id = ?').run(id);
        db.prepare('UPDATE order_reviews SET driver_id = NULL WHERE driver_id = ?').run(
          id
        );

        db.prepare('DELETE FROM drivers WHERE user_id = ?').run(id);
        db.prepare("DELETE FROM users WHERE id = ? AND role = 'driver'").run(id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        res.status(500).json({ error: (err as Error).message });
        return;
      }

      res.json({ ok: true, id });
    }
  );

  // ==================== PRODUCTION MERCHANTS & DEMO CLEANUP ====================

  router.post(
    '/admin/merchants',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = createMerchantAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid merchant account payload' });
        return;
      }

      const storeExists = db
        .prepare('SELECT id FROM stores WHERE id = ?')
        .get(parsed.data.storeId);
      if (!storeExists) {
        res.status(404).json({ error: 'Selected store not found' });
        return;
      }

      const normalizedEmail = parsed.data.email.toLowerCase().trim();
      const emailTaken = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(normalizedEmail);
      if (emailTaken) {
        res.status(409).json({ error: 'Email is already registered' });
        return;
      }

      const id = `user-merch-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO users (id, email, password_hash, name, phone, role, lang, store_id, created_at)
        VALUES (?, ?, ?, ?, ?, 'merchant', 'ar', ?, ?)
      `).run(
        id,
        normalizedEmail,
        hashPassword(parsed.data.password),
        parsed.data.name.trim(),
        parsed.data.phone.trim(),
        parsed.data.storeId,
        now
      );

      res.status(201).json({
        merchant: {
          id,
          email: normalizedEmail,
          name: parsed.data.name.trim(),
          storeId: parsed.data.storeId,
          role: 'merchant',
        },
      });
    }
  );

  router.post(
    '/admin/purge-demo',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      const result = purgeDemoData(db);
      res.json({ ok: true, ...result });
    }
  );

  // ==================== DATABASE BACKUP, RESTORE & SYNC ====================

  router.get(
    '/admin/backup',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      const backup = exportDatabaseBackup(db);
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="carto-backup-${stamp}.json"`
      );
      res.json(backup);
    }
  );

  router.post(
    '/admin/backup/sync',
    requireAuth,
    requireRole('admin'),
    async (_req, res) => {
      if (!snapshotManager) {
        res.status(400).json({ error: 'Snapshot manager unavailable' });
        return;
      }
      const synced = await snapshotManager.flushNow();
      res.json({ ok: synced, persistence: snapshotManager.getStatus() });
    }
  );

  router.post(
    '/admin/restore',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      try {
        const result = restoreDatabaseBackup(db, req.body as CartoBackupPayload);
        await snapshotManager?.flushNow().catch(() => {});
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  return router;
}
