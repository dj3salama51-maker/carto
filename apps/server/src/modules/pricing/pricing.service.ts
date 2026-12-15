import {
  calculateDeliveryPriceFromDistance,
  DEFAULT_PRICING_RULES,
  type Coordinates,
  type DeliveryPriceEstimate,
  type DeliveryPricingRules,
} from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';
import type { RoutingService } from '../geo/routing.service.js';
import type { ZonesService } from '../zones/zones.service.js';

const PRICING_RULES_KEY = 'delivery_pricing_rules';

/**
 * Manages Admin-configurable delivery pricing rules and real-route price estimates.
 */
export class PricingService {
  constructor(
    private readonly db: CartoDb,
    private readonly routingService: RoutingService,
    private readonly zonesService?: ZonesService
  ) {}

  getRules(): DeliveryPricingRules {
    const row = this.db
      .prepare('SELECT value, updated_at FROM system_settings WHERE key = ?')
      .get(PRICING_RULES_KEY) as { value: string; updated_at: string } | undefined;

    if (!row) {
      return { ...DEFAULT_PRICING_RULES };
    }

    try {
      const parsed = JSON.parse(row.value) as Partial<DeliveryPricingRules>;
      return {
        ...DEFAULT_PRICING_RULES,
        ...parsed,
        updatedAt: row.updated_at,
      };
    } catch {
      return { ...DEFAULT_PRICING_RULES };
    }
  }

  updateRules(input: Partial<DeliveryPricingRules>): DeliveryPricingRules {
    const current = this.getRules();
    const next: DeliveryPricingRules = {
      baseFeeEgp: input.baseFeeEgp ?? current.baseFeeEgp,
      includedBaseKm: input.includedBaseKm ?? current.includedBaseKm,
      perKmFeeEgp: input.perKmFeeEgp ?? current.perKmFeeEgp,
      minFeeEgp: input.minFeeEgp ?? current.minFeeEgp,
      maxFeeEgp: input.maxFeeEgp ?? current.maxFeeEgp,
      driverSharePct: input.driverSharePct ?? current.driverSharePct,
      driverFixedBonusEgp: input.driverFixedBonusEgp ?? current.driverFixedBonusEgp,
      roadFallbackFactor: input.roadFallbackFactor ?? current.roadFallbackFactor,
      applyStoreBaseOverride:
        input.applyStoreBaseOverride ?? current.applyStoreBaseOverride,
      settlementCycleDefault:
        input.settlementCycleDefault ?? current.settlementCycleDefault,
    };

    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `)
      .run(PRICING_RULES_KEY, JSON.stringify(next), now);

    return {
      ...next,
      updatedAt: now,
    };
  }

  async estimateDelivery(input: {
    from: Coordinates;
    to: Coordinates;
    storeBaseFeeOverride?: number | null;
    includeGeometry?: boolean;
  }): Promise<DeliveryPriceEstimate> {
    const rules = this.getRules();
    const route = await this.routingService.getDrivingRoute(
      input.from,
      input.to,
      rules.roadFallbackFactor
    );

    const detectedZone =
      this.zonesService?.detectZone(input.from.lat, input.from.lng) ?? null;

    const breakdown = calculateDeliveryPriceFromDistance(route, rules, {
      storeBaseFeeOverride: input.storeBaseFeeOverride ?? null,
      zoneBaseFeeOverride: detectedZone?.baseFeeOverride ?? null,
      surgeMultiplier: detectedZone?.surgeMultiplier ?? 1,
    });

    const sanitizedRoute =
      input.includeGeometry === false
        ? { ...route, geometry: undefined }
        : route;

    return {
      route: sanitizedRoute,
      breakdown,
      zoneId: detectedZone?.id ?? null,
      zoneNameAr: detectedZone?.nameAr ?? null,
      zoneNameEn: detectedZone?.nameEn ?? null,
      rules,
    };
  }
}
