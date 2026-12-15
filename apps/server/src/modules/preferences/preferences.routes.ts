import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { SavedAddress, UserFavorite } from '@carto/shared';
import { requireAuth, type AuthenticatedRequest } from '../../core/auth.js';
import type { CartoDb } from '../../core/db/database.js';
import type { PreferencesService } from './preferences.service.js';

const updatePrefsSchema = z.object({
  favoriteCategories: z
    .array(z.enum(['restaurant', 'supermarket', 'pharmacy', 'general']))
    .optional(),
  preferredTags: z.array(z.string()).optional(),
  priceTier: z.enum(['budget', 'balanced', 'premium']).optional(),
  deliveryPriority: z.enum(['fastest', 'cheapest', 'balanced']).optional(),
  dietaryNotes: z.string().max(300).optional(),
});

const signalSchema = z.object({
  signalType: z.enum(['order', 'ai_query', 'like', 'view']),
  category: z.enum(['restaurant', 'supermarket', 'pharmacy', 'general']).nullable().optional(),
  tags: z.array(z.string()).optional(),
  storeId: z.string().nullable().optional(),
  productId: z.string().nullable().optional(),
  weight: z.number().min(0.1).max(10).optional(),
});

const createAddressSchema = z.object({
  label: z.string().min(1).max(60),
  addressText: z.string().min(3).max(240),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  isDefault: z.boolean().optional(),
  building: z.string().max(40).optional(),
  floor: z.string().max(20).optional(),
  apartment: z.string().max(20).optional(),
  landmark: z.string().max(120).optional(),
});

const toggleFavoriteSchema = z.object({
  targetType: z.enum(['store', 'product']),
  targetId: z.string().min(1),
});

interface AddressRow {
  id: string;
  user_id: string;
  label: string;
  address_text: string;
  lat: number;
  lng: number;
  is_default: number;
  building?: string;
  floor?: string;
  apartment?: string;
  landmark?: string;
}

function mapAddressRow(row: AddressRow): SavedAddress {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    addressText: row.address_text,
    lat: row.lat,
    lng: row.lng,
    isDefault: row.is_default === 1,
    building: row.building || undefined,
    floor: row.floor || undefined,
    apartment: row.apartment || undefined,
    landmark: row.landmark || undefined,
  };
}

export function createPreferencesRouter(
  db: CartoDb,
  preferencesService: PreferencesService
): Router {
  const router = Router();

  router.get('/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const prefs = preferencesService.getUserPreferences(req.auth!.userId);
    res.json({ preferences: prefs });
  });

  router.put('/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = updatePrefsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid preferences payload', details: parsed.error.flatten() });
      return;
    }
    const updated = preferencesService.updateUserPreferences(req.auth!.userId, parsed.data);
    res.json({ preferences: updated });
  });

  router.post('/preferences/signal', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = signalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signal payload' });
      return;
    }
    preferencesService.recordSignal(req.auth!.userId, parsed.data);
    res.status(201).json({ ok: true });
  });

  router.get('/recommendations', requireAuth, (req: AuthenticatedRequest, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const limit = Number(req.query.limit) || 8;
    const coords =
      Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;

    const recommendations = preferencesService.getPersonalizedRecommendations(
      req.auth!.userId,
      coords,
      limit
    );
    res.json({ recommendations });
  });

  router.get('/addresses', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM saved_addresses WHERE user_id = ? ORDER BY is_default DESC')
      .all(req.auth!.userId) as unknown as AddressRow[];
    res.json({ addresses: rows.map(mapAddressRow) });
  });

  router.post('/addresses', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = createAddressSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid address payload' });
      return;
    }
    const {
      label,
      addressText,
      lat,
      lng,
      isDefault,
      building,
      floor,
      apartment,
      landmark,
    } = parsed.data;
    const id = `addr-${crypto.randomUUID()}`;

    if (isDefault) {
      db.prepare('UPDATE saved_addresses SET is_default = 0 WHERE user_id = ?').run(
        req.auth!.userId
      );
    }

    db.prepare(`
      INSERT INTO saved_addresses (
        id, user_id, label, address_text, lat, lng, is_default, building, floor, apartment, landmark
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.auth!.userId,
      label,
      addressText,
      lat,
      lng,
      isDefault ? 1 : 0,
      building ?? '',
      floor ?? '',
      apartment ?? '',
      landmark ?? ''
    );

    const row = db
      .prepare('SELECT * FROM saved_addresses WHERE id = ?')
      .get(id) as unknown as AddressRow;
    res.status(201).json({ address: mapAddressRow(row) });
  });

  router.delete('/addresses/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare('DELETE FROM saved_addresses WHERE id = ? AND user_id = ?').run(
      String(req.params.id),
      req.auth!.userId
    );
    res.json({ ok: true });
  });

  router.get('/favorites', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare('SELECT target_type, target_id FROM user_favorites WHERE user_id = ?')
      .all(req.auth!.userId) as unknown as Array<{
      target_type: 'store' | 'product';
      target_id: string;
    }>;

    const favorites: UserFavorite[] = rows.map((r) => ({
      targetType: r.target_type,
      targetId: r.target_id,
    }));
    res.json({ favorites });
  });

  router.post('/favorites/toggle', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = toggleFavoriteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid favorite payload' });
      return;
    }

    const { targetType, targetId } = parsed.data;
    const existing = db
      .prepare(
        'SELECT id FROM user_favorites WHERE user_id = ? AND target_type = ? AND target_id = ?'
      )
      .get(req.auth!.userId, targetType, targetId) as { id: string } | undefined;

    let favorited = false;
    if (existing) {
      db.prepare('DELETE FROM user_favorites WHERE id = ?').run(existing.id);
      favorited = false;
    } else {
      db.prepare(`
        INSERT INTO user_favorites (id, user_id, target_type, target_id, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        `fav-${crypto.randomUUID()}`,
        req.auth!.userId,
        targetType,
        targetId,
        new Date().toISOString()
      );
      favorited = true;

      // Feed AI preference learning when user likes a store or product
      if (targetType === 'product') {
        const prod = db
          .prepare('SELECT category, tags_json, store_id FROM products WHERE id = ?')
          .get(targetId) as
          | { category: 'restaurant' | 'supermarket' | 'pharmacy' | 'general'; tags_json: string; store_id: string }
          | undefined;
        if (prod) {
          preferencesService.recordSignal(req.auth!.userId, {
            signalType: 'like',
            category: prod.category,
            tags: JSON.parse(prod.tags_json) as string[],
            storeId: prod.store_id,
            productId: targetId,
            weight: 1.5,
          });
        }
      } else {
        const st = db
          .prepare('SELECT category, tags_json FROM stores WHERE id = ?')
          .get(targetId) as
          | { category: 'restaurant' | 'supermarket' | 'pharmacy' | 'general'; tags_json: string }
          | undefined;
        if (st) {
          preferencesService.recordSignal(req.auth!.userId, {
            signalType: 'like',
            category: st.category,
            tags: JSON.parse(st.tags_json) as string[],
            storeId: targetId,
            weight: 1.5,
          });
        }
      }
    }

    res.json({ favorited, targetType, targetId });
  });

  return router;
}
