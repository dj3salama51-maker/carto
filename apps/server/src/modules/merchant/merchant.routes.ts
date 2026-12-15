import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../../core/auth.js';
import type { CartoDb } from '../../core/db/database.js';
import {
  mapProductRow,
  mapStoreRow,
  type ProductRow,
  type StoreRow,
} from '../catalog/catalog.routes.js';
import type { OrdersService } from '../orders/orders.service.js';

const createMerchantProductSchema = z.object({
  nameAr: z.string().min(2),
  nameEn: z.string().min(2),
  descriptionAr: z.string().default('منتج طازج من المتجر'),
  descriptionEn: z.string().default('Fresh store item'),
  price: z.number().min(1).max(100000),
  imageEmoji: z.string().min(1).max(8).default('🍽️'),
  weightKg: z.number().min(0.05).max(100).default(0.5),
  tags: z.array(z.string()).default(['daily']),
});

const patchMerchantProductSchema = z.object({
  nameAr: z.string().min(2).optional(),
  nameEn: z.string().min(2).optional(),
  price: z.number().min(1).max(100000).optional(),
  isAvailable: z.boolean().optional(),
  popular: z.boolean().optional(),
});

export function createMerchantRouter(
  db: CartoDb,
  ordersService: OrdersService
): Router {
  const router = Router();

  function resolveMerchantStoreId(req: AuthenticatedRequest): string | null {
    if (req.auth?.storeId) return req.auth.storeId;
    const row = db
      .prepare('SELECT store_id FROM users WHERE id = ?')
      .get(req.auth!.userId) as { store_id?: string | null } | undefined;
    return row?.store_id ?? null;
  }

  router.get(
    '/merchant/workspace',
    requireAuth,
    requireRole('merchant', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const storeId =
        req.auth!.role === 'admin' && typeof req.query.storeId === 'string'
          ? req.query.storeId
          : resolveMerchantStoreId(req);

      if (!storeId) {
        res.status(404).json({ error: 'No store linked to this merchant account' });
        return;
      }

      const storeRow = db
        .prepare('SELECT * FROM stores WHERE id = ?')
        .get(storeId) as StoreRow | undefined;
      if (!storeRow) {
        res.status(404).json({ error: 'Linked store not found' });
        return;
      }

      const productRows = db
        .prepare('SELECT * FROM products WHERE store_id = ? ORDER BY popular DESC, name_en ASC')
        .all(storeId) as unknown as ProductRow[];

      const orders = ordersService.listOrdersForStore(storeId);
      const totalRevenue = orders
        .filter((o) => o.status !== 'cancelled')
        .reduce((sum, o) => sum + o.subtotal, 0);
      const activeOrders = orders.filter(
        (o) => !['delivered', 'cancelled'].includes(o.status)
      ).length;
      const deliveredOrders = orders.filter((o) => o.status === 'delivered').length;

      res.json({
        store: mapStoreRow(storeRow),
        products: productRows.map((p) => mapProductRow(p)),
        orders,
        stats: {
          totalRevenue: Math.round(totalRevenue * 100) / 100,
          activeOrders,
          deliveredOrders,
          totalOrders: orders.length,
        },
      });
    }
  );

  router.patch(
    '/merchant/store/toggle',
    requireAuth,
    requireRole('merchant', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const storeId = resolveMerchantStoreId(req);
      if (!storeId) {
        res.status(404).json({ error: 'No store linked to merchant' });
        return;
      }
      const row = db
        .prepare('SELECT * FROM stores WHERE id = ?')
        .get(storeId) as StoreRow | undefined;
      if (!row) {
        res.status(404).json({ error: 'Store not found' });
        return;
      }
      const nextOpen = row.is_open === 1 ? 0 : 1;
      db.prepare('UPDATE stores SET is_open = ? WHERE id = ?').run(nextOpen, storeId);
      const updated = db
        .prepare('SELECT * FROM stores WHERE id = ?')
        .get(storeId) as unknown as StoreRow;
      res.json({ store: mapStoreRow(updated) });
    }
  );

  router.post(
    '/merchant/products',
    requireAuth,
    requireRole('merchant'),
    (req: AuthenticatedRequest, res) => {
      const storeId = resolveMerchantStoreId(req);
      if (!storeId) {
        res.status(404).json({ error: 'No store linked to merchant' });
        return;
      }
      const parsed = createMerchantProductSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid product payload' });
        return;
      }
      const storeRow = db
        .prepare('SELECT category FROM stores WHERE id = ?')
        .get(storeId) as { category: string } | undefined;
      if (!storeRow) {
        res.status(404).json({ error: 'Store not found' });
        return;
      }

      const id = `prod-${crypto.randomUUID().slice(0, 8)}`;
      const p = parsed.data;
      db.prepare(`
        INSERT INTO products (
          id, store_id, name_ar, name_en, description_ar, description_en,
          price, category, tags_json, image_emoji, image_url, popular, rating, is_available, weight_kg
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 4.8, 1, ?)
      `).run(
        id,
        storeId,
        p.nameAr.trim(),
        p.nameEn.trim(),
        p.descriptionAr.trim(),
        p.descriptionEn.trim(),
        p.price,
        storeRow.category,
        JSON.stringify(p.tags),
        p.imageEmoji,
        p.weightKg
      );

      const created = db
        .prepare('SELECT * FROM products WHERE id = ?')
        .get(id) as unknown as ProductRow;
      res.status(201).json({ product: mapProductRow(created) });
    }
  );

  router.patch(
    '/merchant/products/:id',
    requireAuth,
    requireRole('merchant'),
    (req: AuthenticatedRequest, res) => {
      const storeId = resolveMerchantStoreId(req);
      const prodId = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM products WHERE id = ? AND store_id = ?')
        .get(prodId, storeId) as ProductRow | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Product not found in your store' });
        return;
      }

      const parsed = patchMerchantProductSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid product update payload' });
        return;
      }
      const d = parsed.data;
      db.prepare(`
        UPDATE products
        SET name_ar = ?, name_en = ?, price = ?, is_available = ?, popular = ?
        WHERE id = ?
      `).run(
        d.nameAr ?? existing.name_ar,
        d.nameEn ?? existing.name_en,
        d.price ?? existing.price,
        d.isAvailable !== undefined ? (d.isAvailable ? 1 : 0) : existing.is_available,
        d.popular !== undefined ? (d.popular ? 1 : 0) : existing.popular ?? 0,
        prodId
      );

      const updated = db
        .prepare('SELECT * FROM products WHERE id = ?')
        .get(prodId) as unknown as ProductRow;
      res.json({ product: mapProductRow(updated) });
    }
  );

  return router;
}
