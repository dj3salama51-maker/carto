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

export function createCatalogRouter(db: CartoDb): Router {
  const router = Router();

  router.get('/stores', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const coords =
      Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;

    const rows = db.prepare('SELECT * FROM stores').all() as unknown as StoreRow[];
    let stores = rows.map((row) => mapStoreRow(row, coords));

    if (category && category !== 'all') {
      stores = stores.filter((s) => s.category === category);
    }

    if (search) {
      stores = stores.filter(
        (s) =>
          s.nameAr.toLowerCase().includes(search) ||
          s.nameEn.toLowerCase().includes(search) ||
          s.descriptionAr.toLowerCase().includes(search) ||
          s.descriptionEn.toLowerCase().includes(search) ||
          s.tags.some((t) => t.toLowerCase().includes(search))
      );
    }

    if (coords) {
      stores.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
    } else {
      stores.sort((a, b) => b.rating - a.rating);
    }

    res.json({ stores });
  });

  router.get('/stores/:id', (req, res) => {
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

    res.json({
      store: mapStoreRow(storeRow, coords),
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

    const rows = db
      .prepare(`
        SELECT p.*, s.name_ar AS store_name_ar, s.name_en AS store_name_en,
               s.lat AS store_lat, s.lng AS store_lng
        FROM products p
        JOIN stores s ON p.store_id = s.id
        WHERE p.is_available = 1
      `)
      .all() as unknown as ProductRow[];

    let products = rows.map((row) => mapProductRow(row, coords));

    if (category && category !== 'all') {
      products = products.filter((p) => p.category === category);
    }
    if (tag) {
      products = products.filter((p) => p.tags.some((t) => t.toLowerCase() === tag));
    }
    if (Number.isFinite(maxPrice) && maxPrice > 0) {
      products = products.filter((p) => p.price <= maxPrice);
    }
    if (search) {
      products = products.filter(
        (p) =>
          p.nameAr.toLowerCase().includes(search) ||
          p.nameEn.toLowerCase().includes(search) ||
          p.descriptionAr.toLowerCase().includes(search) ||
          p.descriptionEn.toLowerCase().includes(search) ||
          p.tags.some((t) => t.toLowerCase().includes(search))
      );
    }

    res.json({ products });
  });

  return router;
}
