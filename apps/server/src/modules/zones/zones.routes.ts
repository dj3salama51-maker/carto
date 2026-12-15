import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../core/auth.js';
import type { ZonesService } from './zones.service.js';

const zoneSchema = z.object({
  nameAr: z.string().min(2),
  nameEn: z.string().min(2),
  city: z.string().min(2).default('Cairo'),
  centerLat: z.number().min(-90).max(90),
  centerLng: z.number().min(-180).max(180),
  radiusKm: z.number().min(0.5).max(50).default(4),
  surgeMultiplier: z.number().min(0.5).max(5).default(1),
  baseFeeOverride: z.number().min(0).max(200).nullable().optional(),
  isActive: z.boolean().default(true),
});

const patchZoneSchema = zoneSchema.partial();

export function createZonesRouter(zonesService: ZonesService): Router {
  const router = Router();

  router.get('/zones', (_req, res) => {
    res.json({ zones: zonesService.listZones(false) });
  });

  router.get('/zones/detect', (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid lat and lng are required' });
      return;
    }
    const zone = zonesService.detectZone(lat, lng);
    res.json({ zone });
  });

  router.post(
    '/admin/zones',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = zoneSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid zone payload', details: parsed.error.flatten() });
        return;
      }
      const zone = zonesService.createZone(parsed.data);
      res.status(201).json({ zone });
    }
  );

  router.put(
    '/admin/zones/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = patchZoneSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid zone update payload' });
        return;
      }
      const zone = zonesService.updateZone(String(req.params.id), parsed.data);
      if (!zone) {
        res.status(404).json({ error: 'Zone not found' });
        return;
      }
      res.json({ zone });
    }
  );

  router.delete(
    '/admin/zones/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const ok = zonesService.deleteZone(String(req.params.id));
      if (!ok) {
        res.status(404).json({ error: 'Zone not found' });
        return;
      }
      res.json({ ok: true, id: String(req.params.id) });
    }
  );

  return router;
}
