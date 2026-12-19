import {
  haversineDistanceKm,
  roundTo,
  type Coordinates,
  type RouteDistanceResult,
} from '@carto/shared';

interface CachedRouteEntry {
  result: RouteDistanceResult;
  expiresAt: number;
}

export interface RoutingServiceOptions {
  enableExternal?: boolean;
  fetchFn?: typeof fetch;
  osrmBaseUrl?: string;
  timeoutMs?: number;
  getGoogleApiKey?: () => string;
}

const ROUTE_CACHE_TTL_MS = 15 * 60 * 1000;
const ROUTE_CACHE_MAX = 2000;

/**
 * Decodes a Google Routes / Directions encoded polyline string into [lat, lng] coordinates.
 */
export function decodeEncodedPolyline(encoded: string): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push([Number((lat / 1e5).toFixed(6)), Number((lng / 1e5).toFixed(6))]);
  }

  return points;
}

function parseGoogleDurationSeconds(raw?: string): number {
  if (!raw) return Number.POSITIVE_INFINITY;
  const num = Number.parseFloat(raw.replace(/s$/i, ''));
  return Number.isFinite(num) ? num : Number.POSITIVE_INFINITY;
}

/**
 * Computes the best/fastest driving route over actual roads using Google Routes API v2
 * (traffic-aware + alternative routes) when configured, falling back cleanly to OSRM
 * fastest-alternative road routing and then a resilient road-factor estimate.
 */
export class RoutingService {
  private readonly cache = new Map<string, CachedRouteEntry>();
  private readonly enableExternal: boolean;
  private readonly fetchFn: typeof fetch;
  private readonly osrmBaseUrl: string;
  private readonly timeoutMs: number;
  private getGoogleApiKey?: () => string;

  constructor(options?: RoutingServiceOptions) {
    const isTestEnv = Boolean(
      process.env.VITEST ||
        process.env.NODE_ENV === 'test' ||
        process.execArgv.some((a) => a.includes('test')) ||
        process.argv.includes('--test')
    );
    this.enableExternal =
      options?.enableExternal ??
      (!isTestEnv && process.env.CARTO_ENABLE_EXTERNAL_ROUTING !== 'false');
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
    this.osrmBaseUrl =
      options?.osrmBaseUrl ??
      process.env.OSRM_BASE_URL ??
      'https://router.project-osrm.org';
    this.timeoutMs = options?.timeoutMs ?? 4500;
    this.getGoogleApiKey = options?.getGoogleApiKey;
  }

  setGoogleApiKeyProvider(provider: () => string): void {
    this.getGoogleApiKey = provider;
  }

  clearCache(): void {
    this.cache.clear();
  }

  private resolveGoogleKey(): string {
    const dynamicKey = this.getGoogleApiKey?.().trim() ?? '';
    if (dynamicKey) return dynamicKey;
    return (process.env.GOOGLE_MAPS_API_KEY ?? '').trim();
  }

  private cacheKey(from: Coordinates, to: Coordinates, engine: 'google' | 'osrm'): string {
    return `${engine}:${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  }

  private getCachedRoute(
    from: Coordinates,
    to: Coordinates,
    engine: 'google' | 'osrm'
  ): RouteDistanceResult | null {
    const key = this.cacheKey(from, to, engine);
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry.result;
  }

  private setCache(
    from: Coordinates,
    to: Coordinates,
    engine: 'google' | 'osrm',
    result: RouteDistanceResult
  ): void {
    if (this.cache.size >= ROUTE_CACHE_MAX) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(this.cacheKey(from, to, engine), {
      result,
      expiresAt: Date.now() + ROUTE_CACHE_TTL_MS,
    });
  }

  estimateFallbackRoadRoute(
    from: Coordinates,
    to: Coordinates,
    roadFallbackFactor = 1.32
  ): RouteDistanceResult {
    const straightLineKm = haversineDistanceKm(from, to);
    if (straightLineKm <= 0.01) {
      return {
        distanceKm: 0,
        durationMinutes: 1,
        straightLineKm: 0,
        source: 'fallback_road',
        routeLabel: 'Same location',
        geometry: [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ],
      };
    }
    const factor = Math.min(2.5, Math.max(1.0, roadFallbackFactor));
    const distanceKm = roundTo(straightLineKm * factor, 2);
    const durationMinutes = Math.max(2, Math.round((distanceKm / 26) * 60));
    return {
      distanceKm,
      durationMinutes,
      straightLineKm,
      source: 'fallback_road',
      routeLabel: 'Road estimate fallback',
      geometry: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
    };
  }

  private async fetchGoogleFastestRoute(
    from: Coordinates,
    to: Coordinates,
    straightLineKm: number,
    apiKey: string
  ): Promise<RouteDistanceResult | null> {
    try {
      const response = await this.fetchFn(
        'https://routes.googleapis.com/directions/v2:computeRoutes',
        {
          method: 'POST',
          signal: AbortSignal.timeout(this.timeoutMs),
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask':
              'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.description',
          },
          body: JSON.stringify({
            origin: {
              location: { latLng: { latitude: from.lat, longitude: from.lng } },
            },
            destination: {
              location: { latLng: { latitude: to.lat, longitude: to.lng } },
            },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_AWARE',
            computeAlternativeRoutes: true,
          }),
        }
      );

      if (!response.ok) return null;

      const data = (await response.json()) as {
        routes?: Array<{
          distanceMeters?: number;
          duration?: string;
          description?: string;
          polyline?: { encodedPolyline?: string };
        }>;
      };

      const validRoutes = (data.routes ?? []).filter(
        (r) => typeof r.distanceMeters === 'number' && r.distanceMeters >= 0
      );
      if (validRoutes.length === 0) return null;

      validRoutes.sort(
        (a, b) =>
          parseGoogleDurationSeconds(a.duration) -
          parseGoogleDurationSeconds(b.duration)
      );
      const best = validRoutes[0];
      const seconds = parseGoogleDurationSeconds(best.duration);
      const encoded = best.polyline?.encodedPolyline;
      const geometry = encoded ? decodeEncodedPolyline(encoded) : undefined;

      return {
        distanceKm: roundTo((best.distanceMeters ?? 0) / 1000, 2),
        durationMinutes: Number.isFinite(seconds)
          ? Math.max(1, Math.round(seconds / 60))
          : Math.max(2, Math.round(((best.distanceMeters ?? 0) / 1000 / 28) * 60)),
        straightLineKm,
        source: 'google_routes',
        routeLabel: best.description?.trim()
          ? `Google Fastest (${best.description.trim()})`
          : 'Google Traffic-Aware Fastest',
        alternativeCount: validRoutes.length,
        geometry: geometry && geometry.length >= 2 ? geometry : undefined,
      };
    } catch {
      return null;
    }
  }

  private async fetchOsrmFastestRoute(
    from: Coordinates,
    to: Coordinates,
    straightLineKm: number
  ): Promise<RouteDistanceResult | null> {
    try {
      const url = `${this.osrmBaseUrl}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?alternatives=true&overview=full&geometries=geojson`;
      const response = await this.fetchFn(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: {
          Accept: 'application/json',
          'User-Agent': 'CartoDelivery/1.0',
        },
      });
      if (!response.ok) return null;

      const data = (await response.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };

      const validRoutes = (data.routes ?? []).filter(
        (r) => typeof r.distance === 'number' && typeof r.duration === 'number'
      );
      if (validRoutes.length === 0) return null;

      validRoutes.sort((a, b) => (a.duration ?? 0) - (b.duration ?? 0));
      const best = validRoutes[0];
      const rawCoords = best.geometry?.coordinates;
      const geometry: Array<[number, number]> | undefined = Array.isArray(rawCoords)
        ? rawCoords
            .filter((pt) => Array.isArray(pt) && pt.length >= 2)
            .map(([lng, lat]) => [lat, lng])
        : undefined;

      return {
        distanceKm: roundTo((best.distance ?? 0) / 1000, 2),
        durationMinutes: Math.max(1, Math.round((best.duration ?? 60) / 60)),
        straightLineKm,
        source: 'osrm',
        routeLabel: 'OSRM Fastest Road',
        alternativeCount: validRoutes.length,
        geometry: geometry && geometry.length >= 2 ? geometry : undefined,
      };
    } catch {
      return null;
    }
  }

  /**
   * Resolves fastest driving route over actual road network (Google Routes API first when configured,
   * otherwise OSRM fastest-alternative road route, then road-factor fallback).
   */
  async getDrivingRoute(
    from: Coordinates,
    to: Coordinates,
    roadFallbackFactor = 1.32
  ): Promise<RouteDistanceResult> {
    const straightLineKm = haversineDistanceKm(from, to);
    if (straightLineKm <= 0.01) {
      return {
        distanceKm: 0,
        durationMinutes: 1,
        straightLineKm: 0,
        source: this.resolveGoogleKey() ? 'google_routes' : 'osrm',
        routeLabel: 'Same location',
        geometry: [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ],
      };
    }

    const googleKey = this.resolveGoogleKey();
    const preferredEngine: 'google' | 'osrm' = googleKey ? 'google' : 'osrm';
    const cached = this.getCachedRoute(from, to, preferredEngine);
    if (cached) {
      return cached;
    }

    if (!this.enableExternal || typeof this.fetchFn !== 'function') {
      return this.estimateFallbackRoadRoute(from, to, roadFallbackFactor);
    }

    if (googleKey) {
      const googleResult = await this.fetchGoogleFastestRoute(
        from,
        to,
        straightLineKm,
        googleKey
      );
      if (googleResult) {
        this.setCache(from, to, 'google', googleResult);
        return googleResult;
      }
    }

    const osrmCached =
      preferredEngine === 'google' ? this.getCachedRoute(from, to, 'osrm') : null;
    if (osrmCached) {
      return osrmCached;
    }

    const osrmResult = await this.fetchOsrmFastestRoute(from, to, straightLineKm);
    if (osrmResult) {
      this.setCache(from, to, 'osrm', osrmResult);
      return osrmResult;
    }

    return this.estimateFallbackRoadRoute(from, to, roadFallbackFactor);
  }
}
