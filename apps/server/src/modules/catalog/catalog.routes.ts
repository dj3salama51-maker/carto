import { Router } from 'express';
import {
  calculateDeliveryFee,
  estimateEtaMinutes,
  haversineDistanceKm,
  type Product,
  type Store,
  type StoreCategory,
} from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';
import type { PricingService } from '../pricing/pricing.service.js';

export interface StoreRow {
  id: string;
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  category: StoreCategory;
  lat: number;
  lng: number;
  address_ar: string;
  address_en: string;
  rating: number;
  review_count?: number;
  prep_minutes: number;
  delivery_fee_base: number;
  image_emoji: string;
  cover_url?: string;
  badge_ar?: string;
  badge_en?: string;
  tags_json: string;
  is_open: number;
}

export interface ProductRow {
  id: string;
  store_id: string;
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  price: number;
  category: StoreCategory;
  tags_json: string;
  image_emoji: string;
  image_url?: string;
  popular?: number;
  rating: number;
  is_available: number;
  weight_kg: number;
  store_name_ar?: string;
  store_name_en?: string;
  store_lat?: number;
  store_lng?: number;
}

export function mapStoreRow(row: StoreRow, coords?: { lat: number; lng: number }): Store {
  const store: Store = {
    id: row.id,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    descriptionAr: row.description_ar,
    descriptionEn: row.description_en,
    category: row.category,
    lat: row.lat,
    lng: row.lng,
    addressAr: row.address_ar,
    addressEn: row.address_en,
    rating: row.rating,
    reviewCount: row.review_count ?? 120,
    prepMinutes: row.prep_minutes,
    deliveryFeeBase: row.delivery_fee_base,
    imageEmoji: row.image_emoji,
    coverUrl: row.cover_url ?? '',
    badgeAr: row.badge_ar || undefined,
    badgeEn: row.badge_en || undefined,
    tags: JSON.parse(row.tags_json) as string[],
    isOpen: row.is_open === 1,
  };

  if (coords) {
    const distanceKm = haversineDistanceKm(coords, { lat: row.lat, lng: row.lng });
    store.distanceKm = distanceKm;
    store.etaMinutes = estimateEtaMinutes(distanceKm, 'motorcycle', row.prep_minutes);
    store.estimatedDeliveryFee = calculateDeliveryFee(distanceKm, row.delivery_fee_base);
  }

  return store;
}

export function mapProductRow(
  row: ProductRow,
  coords?: { lat: number; lng: number }
): Product {
  const product: Product = {
    id: row.id,
    storeId: row.store_id,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    descriptionAr: row.description_ar,
    descriptionEn: row.description_en,
    price: row.price,
    category: row.category,
    tags: JSON.parse(row.tags_json) as string[],
    imageEmoji: row.image_emoji,
    imageUrl: row.image_url ?? '',
    popular: row.popular === 1,
    rating: row.rating,
    isAvailable: row.is_available === 1,
    weightKg: row.weight_kg,
  };

  if (row.store_name_ar) product.storeNameAr = row.store_name_ar;
  if (row.store_name_en) product.storeNameEn = row.store_name_en;
  if (coords && row.store_lat != null && row.store_lng != null) {
    product.storeDistanceKm = haversineDistanceKm(coords, {
      lat: row.store_lat,
      lng: row.store_lng,
    });
  }

  return product;
}

export function createCatalogRouter(
  db: CartoDb,
  pricingService?: PricingService
): Router {
  const router = Router();

  router.get('/stores', async (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const coords =
      Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const page = Math.max(1, Number(req.query.page) || 1);
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (category && category !== 'all') {
      conditions.push('category = ?');
      params.push(category);
    }
    if (search) {
      conditions.push(
        '(LOWER(name_ar) LIKE ? OR LOWER(name_en) LIKE ? OR LOWER(description_ar) LIKE ? OR LOWER(description_en) LIKE ? OR LOWER(tags_json) LIKE ?)'
      );
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }
    const radiusKm = Number(req.query.radiusKm);
    if (coords && Number.isFinite(radiusKm) && radiusKm > 0) {
      const latDelta = radiusKm / 111;
      const lngDelta = radiusKm / (111 * Math.max(0.2, Math.cos((coords.lat * Math.PI) / 180)));
      conditions.push('lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?');
      params.push(
        coords.lat - latDelta,
        coords.lat + latDelta,
        coords.lng - lngDelta,
        coords.lng + lngDelta
      );
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderSql = coords
      ? 'ORDER BY ((lat - ?) * (lat - ?) + (lng - ?) * (lng - ?)) ASC'
      : 'ORDER BY rating DESC';
    const orderParams = coords ? [coords.lat, coords.lat, coords.lng, coords.lng] : [];

    const rows = db
      .prepare(`SELECT * FROM stores ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, ...orderParams, limit, offset) as unknown as StoreRow[];

    const stores = await Promise.all(
      rows.map(async (row, idx) => {
        const mapped = mapStoreRow(row, coords);
        if (coords && pricingService && idx < 6) {
          try {
            const est = await pricingService.estimateDelivery({
              from: { lat: row.lat, lng: row.lng },
              to: coords,
              storeBaseFeeOverride: row.delivery_fee_base,
              includeGeometry: false,
            });
            mapped.distanceKm = est.route.distanceKm;
            mapped.etaMinutes = estimateEtaMinutes(
              est.route.distanceKm,
              'motorcycle',
              row.prep_minutes
            );
            mapped.estimatedDeliveryFee = est.breakdown.deliveryFeeEgp;
          } catch {
            // keep fallback from mapStoreRow
          }
        }
        return mapped;
      })
    );
    res.json({ stores, page, limit });
  });

  router.get('/stores/:id', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const coords =
      Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;

    const storeRow = db
      .prepare('SELECT * FROM stores WHERE id = ?')
      .get(req.params.id) as StoreRow | undefined;

    if (!storeRow) {
      res.status(404).json({ error: 'Store not found' });
      return;
    }

    const productRows = db
      .prepare('SELECT * FROM products WHERE store_id = ? ORDER BY popular DESC, rating DESC')
      .all(req.params.id) as unknown as ProductRow[];

    const store = mapStoreRow(storeRow, coords);
    if (coords && pricingService) {
      try {
        const est = await pricingService.estimateDelivery({
          from: { lat: storeRow.lat, lng: storeRow.lng },
          to: coords,
          storeBaseFeeOverride: storeRow.delivery_fee_base,
          includeGeometry: false,
        });
        store.distanceKm = est.route.distanceKm;
        store.etaMinutes = estimateEtaMinutes(
          est.route.distanceKm,
          'motorcycle',
          storeRow.prep_minutes
        );
        store.estimatedDeliveryFee = est.breakdown.deliveryFeeEgp;
      } catch {
        // fallback already set
      }
    }

    res.json({
      store,
      products: productRows.map((p) => mapProductRow(p)),
    });
  });

  router.get('/products', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const tag = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
    const maxPrice = Number(req.query.maxPrice);
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const coords =
      Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const page = Math.max(1, Number(req.query.page) || 1);
    const offset = (page - 1) * limit;

    const conditions = ['p.is_available = 1'];
    const params: Array<string | number> = [];

    if (category && category !== 'all') {
      conditions.push('p.category = ?');
      params.push(category);
    }
    if (tag) {
      conditions.push('LOWER(p.tags_json) LIKE ?');
      params.push(`%"${tag}"%`);
    }
    if (Number.isFinite(maxPrice) && maxPrice > 0) {
      conditions.push('p.price <= ?');
      params.push(maxPrice);
    }
    if (search) {
      conditions.push(
        '(LOWER(p.name_ar) LIKE ? OR LOWER(p.name_en) LIKE ? OR LOWER(p.description_ar) LIKE ? OR LOWER(p.description_en) LIKE ? OR LOWER(p.tags_json) LIKE ?)'
      );
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }

    const rows = db
      .prepare(`
        SELECT p.*, s.name_ar AS store_name_ar, s.name_en AS store_name_en,
               s.lat AS store_lat, s.lng AS store_lng
        FROM products p
        JOIN stores s ON p.store_id = s.id
        WHERE ${conditions.join(' AND ')}
        ORDER BY p.popular DESC, p.rating DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, limit, offset) as unknown as ProductRow[];

    const products = rows.map((row) => mapProductRow(row, coords));
    res.json({ products, page, limit });
  });

  return router;
}
