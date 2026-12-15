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
}

const ROUTE_CACHE_TTL_MS = 15 * 60 * 1000;
const ROUTE_CACHE_MAX = 2000;

/**
 * Computes actual road-network driving distance and duration via OSRM,
 * with a bounded coordinate cache and resilient road-factor fallback.
 */
export class RoutingService {
  private readonly cache = new Map<string, CachedRouteEntry>();
  private readonly enableExternal: boolean;
  private readonly fetchFn: typeof fetch;
  private readonly osrmBaseUrl: string;
  private readonly timeoutMs: number;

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
    this.timeoutMs = options?.timeoutMs ?? 4000;
  }

  private cacheKey(from: Coordinates, to: Coordinates): string {
    return `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  }

  getCachedRoute(from: Coordinates, to: Coordinates): RouteDistanceResult | null {
    const key = this.cacheKey(from, to);
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry.result;
  }

  private setCache(from: Coordinates, to: Coordinates, result: RouteDistanceResult): void {
    if (this.cache.size >= ROUTE_CACHE_MAX) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(this.cacheKey(from, to), {
      result,
      expiresAt: Date.now() + ROUTE_CACHE_TTL_MS,
    });
  }

  /**
   * Synchronous fallback estimate using straight-line distance multiplied by admin road factor.
   */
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
      geometry: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
    };
  }

  /**
   * Resolves driving route over actual road network via OSRM, falling back gracefully if unreachable.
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
        source: 'osrm',
        geometry: [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ],
      };
    }

    const cached = this.getCachedRoute(from, to);
    if (cached) {
      return cached;
    }

    if (!this.enableExternal || typeof this.fetchFn !== 'function') {
      return this.estimateFallbackRoadRoute(from, to, roadFallbackFactor);
    }

    try {
      const url = `${this.osrmBaseUrl}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=simplified&geometries=geojson`;
      const response = await this.fetchFn(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: {
          Accept: 'application/json',
          'User-Agent': 'CartoDelivery/1.0',
        },
      });
      if (!response.ok) {
        return this.estimateFallbackRoadRoute(from, to, roadFallbackFactor);
      }

      const data = (await response.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };

      const route = data.routes?.[0];
      if (!route || typeof route.distance !== 'number' || typeof route.duration !== 'number') {
        return this.estimateFallbackRoadRoute(from, to, roadFallbackFactor);
      }

      const rawCoords = route.geometry?.coordinates;
      const geometry: Array<[number, number]> | undefined = Array.isArray(rawCoords)
        ? rawCoords
            .filter((pt) => Array.isArray(pt) && pt.length >= 2)
            .map(([lng, lat]) => [lat, lng])
        : undefined;

      const result: RouteDistanceResult = {
        distanceKm: roundTo(route.distance / 1000, 2),
        durationMinutes: Math.max(1, Math.round(route.duration / 60)),
        straightLineKm,
        source: 'osrm',
        geometry: geometry && geometry.length >= 2 ? geometry : undefined,
      };
      this.setCache(from, to, result);
      return result;
    } catch {
      return this.estimateFallbackRoadRoute(from, to, roadFallbackFactor);
    }
  }
}
