import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../../core/auth.js';
import type { PricingService } from '../pricing/pricing.service.js';
import type { GeoService } from './geo.service.js';
import { GeocodeService } from './geocode.service.js';
import type { RoutingService } from './routing.service.js';

const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  heading: z.number().min(0).max(360).optional(),
  speedKmh: z.number().min(0).max(200).optional(),
  source: z.enum(['live', 'manual']).optional(),
});

const statusSchema = z.object({
  isOnline: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  vehicleType: z.enum(['motorcycle', 'car', 'bicycle']).optional(),
});

const relocateSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export function createGeoRouter(
  geoService: GeoService,
  routingService?: RoutingService,
  pricingService?: PricingService
): Router {
  const router = Router();
  const geocodeService = new GeocodeService();

  router.get('/geo/route', async (req, res) => {
    const fromLat = Number(req.query.fromLat);
    const fromLng = Number(req.query.fromLng);
    const toLat = Number(req.query.toLat);
    const toLng = Number(req.query.toLng);

    if (
      !Number.isFinite(fromLat) ||
      !Number.isFinite(fromLng) ||
      !Number.isFinite(toLat) ||
      !Number.isFinite(toLng)
    ) {
      res.status(400).json({ error: 'Valid fromLat, fromLng, toLat, and toLng are required' });
      return;
    }

    const fallbackFactor = pricingService?.getRules().roadFallbackFactor ?? 1.32;
    const route = routingService
      ? await routingService.getDrivingRoute(
          { lat: fromLat, lng: fromLng },
          { lat: toLat, lng: toLng },
          fallbackFactor
        )
      : {
          distanceKm: 0,
          durationMinutes: 1,
          straightLineKm: 0,
          source: 'fallback_road' as const,
          geometry: [
            [fromLat, fromLng] as [number, number],
            [toLat, toLng] as [number, number],
          ],
        };

    res.json({ route });
  });

  router.get('/geo/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const lang = req.query.lang === 'en' ? 'en' : 'ar';
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const bias =
      Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;

    if (!q) {
      res.json({ results: [] });
      return;
    }

    const results = await geocodeService.searchAddress(q, lang, bias);
    res.json({ results });
  });

  router.get('/geo/reverse', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const lang = req.query.lang === 'en' ? 'en' : 'ar';

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid lat and lng are required' });
      return;
    }

    const result = await geocodeService.reverseGeocode(lat, lng, lang);
    res.json({ result });
  });

  router.get('/geo/drivers', (req, res) => {
    const onlineOnly = req.query.onlineOnly === 'true';
    const availableOnly = req.query.availableOnly === 'true';
    const drivers = geoService.listDrivers({ onlineOnly, availableOnly });
    res.json({ drivers });
  });

  router.get('/geo/nearest-drivers', (req, res) => {
    const storeLat = Number(req.query.storeLat);
    const storeLng = Number(req.query.storeLng);
    const customerLat = Number(req.query.customerLat ?? storeLat);
    const customerLng = Number(req.query.customerLng ?? storeLng);
    const heavyOrder = req.query.heavyOrder === 'true';

    if (
      !Number.isFinite(storeLat) ||
      !Number.isFinite(storeLng) ||
      !Number.isFinite(customerLat) ||
      !Number.isFinite(customerLng)
    ) {
      res.status(400).json({ error: 'Valid storeLat and storeLng are required' });
      return;
    }

    const candidates = geoService.findNearestDrivers(
      { lat: storeLat, lng: storeLng },
      { lat: customerLat, lng: customerLng },
      { heavyOrder }
    );

    res.json({ candidates });
  });

  router.post('/geo/relocate-demo-fleet', (req, res) => {
    const parsed = relocateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid lat and lng are required' });
      return;
    }
    const result = geoService.relocateDemoFleet(parsed.data.lat, parsed.data.lng);
    res.json({ ok: true, ...result });
  });

  router.get(
    '/drivers/me/profile',
    requireAuth,
    requireRole('driver'),
    (req: AuthenticatedRequest, res) => {
      const profile = geoService.getDriverProfile(req.auth!.userId);
      if (!profile) {
        res.status(404).json({ error: 'Driver profile not found' });
        return;
      }
      res.json({ driver: profile });
    }
  );

  router.put(
    '/drivers/me/location',
    requireAuth,
    requireRole('driver'),
    (req: AuthenticatedRequest, res) => {
      const parsed = locationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid GPS coordinates' });
        return;
      }
      const driver = geoService.updateDriverLocation(req.auth!.userId, parsed.data);
      if (!driver) {
        res.status(404).json({ error: 'Driver profile not found' });
        return;
      }
      res.json({ driver });
    }
  );

  router.put(
    '/drivers/me/status',
    requireAuth,
    requireRole('driver'),
    (req: AuthenticatedRequest, res) => {
      const parsed = statusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid driver status payload' });
        return;
      }
      const driver = geoService.updateDriverDuty(req.auth!.userId, parsed.data);
      if (!driver) {
        res.status(404).json({ error: 'Driver profile not found' });
        return;
      }
      res.json({ driver });
    }
  );

  return router;
}
