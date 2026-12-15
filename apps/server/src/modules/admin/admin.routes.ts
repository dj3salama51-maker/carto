import crypto from 'node:crypto';
import { Router } from 'express';
import type { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import type { DispatchScoreInfo, SystemMetrics } from '@carto/shared';
import { requireAuth, requireRole } from '../../core/auth.js';
import type { CartoDb } from '../../core/db/database.js';
import type { AIService } from '../ai/ai.service.js';
import { mapStoreRow, type StoreRow } from '../catalog/catalog.routes.js';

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
  tags: z.array(z.string()).default(['daily']),
});

export function createAdminRouter(
  db: CartoDb,
  aiService: AIService,
  io: SocketIOServer
): Router {
  const router = Router();

  router.get(
    '/admin/metrics',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      const orderRows = db
        .prepare('SELECT status, total, dispatch_score_json FROM orders')
        .all() as unknown as Array<{
        status: string;
        total: number;
        dispatch_score_json: string | null;
      }>;

      let activeOrders = 0;
      let deliveredOrders = 0;
      let cancelledOrders = 0;
      let totalRevenue = 0;
      let dispatchDistSum = 0;
      let dispatchDistCount = 0;

      for (const row of orderRows) {
        if (row.status === 'delivered') {
          deliveredOrders += 1;
          totalRevenue += row.total;
        } else if (row.status === 'cancelled') {
          cancelledOrders += 1;
        } else {
          activeOrders += 1;
        }

        if (row.dispatch_score_json) {
          try {
            const parsed = JSON.parse(row.dispatch_score_json) as DispatchScoreInfo;
            dispatchDistSum += parsed.distanceToStoreKm;
            dispatchDistCount += 1;
          } catch {
            // ignore malformed JSON
          }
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

      const aiStatus = aiService.getStatus();

      const metrics: SystemMetrics = {
        totalOrders: orderRows.length,
        activeOrders,
        deliveredOrders,
        cancelledOrders,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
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
        openaiConfigured: aiStatus.openaiConfigured,
        connectedSockets: io.engine.clientsCount,
      };

      res.json({ metrics });
    }
  );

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
          lat, lng, address_ar, address_en, rating, prep_minutes,
          delivery_fee_base, image_emoji, tags_json, is_open
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.8, ?, ?, ?, ?, 1)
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
        JSON.stringify(d.tags)
      );

      const row = db
        .prepare('SELECT * FROM stores WHERE id = ?')
        .get(id) as unknown as StoreRow;
      res.status(201).json({ store: mapStoreRow(row) });
    }
  );

  return router;
}
