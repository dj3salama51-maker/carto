import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../core/auth.js';
import type { CartoDb } from '../../core/db/database.js';
import type { PricingService } from './pricing.service.js';

const updateRulesSchema = z.object({
  baseFeeEgp: z.number().min(0).max(500).optional(),
  includedBaseKm: z.number().min(0).max(50).optional(),
  perKmFeeEgp: z.number().min(0).max(100).optional(),
  minFeeEgp: z.number().min(0).max(500).optional(),
  maxFeeEgp: z.number().min(0).max(5000).optional(),
  driverSharePct: z.number().min(0).max(100).optional(),
  driverFixedBonusEgp: z.number().min(0).max(500).optional(),
  roadFallbackFactor: z.number().min(1).max(2.5).optional(),
  applyStoreBaseOverride: z.boolean().optional(),
  settlementCycleDefault: z.enum(['weekly', 'monthly']).optional(),
});

const estimateSchema = z.object({
  storeId: z.string().min(1).optional(),
  fromLat: z.number().min(-90).max(90).optional(),
  fromLng: z.number().min(-180).max(180).optional(),
  toLat: z.number().min(-90).max(90),
  toLng: z.number().min(-180).max(180),
  includeGeometry: z.boolean().default(true),
});

const googleKeySchema = z.object({
  apiKey: z.string().max(200),
});

export function createPricingRouter(
  db: CartoDb,
  pricingService: PricingService
): Router {
  const router = Router();

  router.get('/pricing/rules', (_req, res) => {
    res.json({
      rules: pricingService.getRules(),
      googleRouting: pricingService.getGoogleRoutingStatus(),
    });
  });

  router.get(
    '/admin/pricing/google-key',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      res.json({ googleRouting: pricingService.getGoogleRoutingStatus() });
    }
  );

  router.put(
    '/admin/pricing/google-key',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = googleKeySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid Google Maps API key payload' });
        return;
      }
      const googleRouting = pricingService.setGoogleMapsApiKey(parsed.data.apiKey);
      res.json({ googleRouting });
    }
  );

  router.put(
    '/admin/pricing/rules',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = updateRulesSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid pricing rules payload',
          details: parsed.error.flatten(),
        });
        return;
      }
      const rules = pricingService.updateRules(parsed.data);
      res.json({ rules });
    }
  );

  router.post('/pricing/estimate', async (req, res) => {
    const parsed = estimateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid route pricing estimate payload',
        details: parsed.error.flatten(),
      });
      return;
    }

    const d = parsed.data;
    let fromLat = d.fromLat;
    let fromLng = d.fromLng;
    let storeBaseFeeOverride: number | null = null;

    if (d.storeId) {
      const store = db
        .prepare('SELECT lat, lng, delivery_fee_base FROM stores WHERE id = ?')
        .get(d.storeId) as
        | { lat: number; lng: number; delivery_fee_base: number }
        | undefined;
      if (!store) {
        res.status(404).json({ error: 'Store not found' });
        return;
      }
      fromLat = store.lat;
      fromLng = store.lng;
      storeBaseFeeOverride = store.delivery_fee_base;
    }

    if (fromLat === undefined || fromLng === undefined) {
      res.status(400).json({ error: 'Provide either storeId or fromLat/fromLng' });
      return;
    }

    const estimate = await pricingService.estimateDelivery({
      from: { lat: fromLat, lng: fromLng },
      to: { lat: d.toLat, lng: d.toLng },
      storeBaseFeeOverride,
      includeGeometry: d.includeGeometry,
    });

    res.json({ estimate });
  });

  return router;
}
