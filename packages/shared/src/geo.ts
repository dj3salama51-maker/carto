import type {
  Coordinates,
  DeliveryPricingRules,
  OrderPricingBreakdown,
  RouteDistanceResult,
  VehicleType,
} from './types.js';

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Computes great-circle distance in kilometers between two GPS coordinates.
 */
export function haversineDistanceKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);

  const h =
    sinLat * sinLat +
    Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;

  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return roundTo(EARTH_RADIUS_KM * c, 2);
}

const VEHICLE_SPEED_KMH: Record<VehicleType, number> = {
  motorcycle: 32,
  car: 26,
  bicycle: 15,
};

/**
 * Estimates total ETA in minutes based on distance, vehicle speed, and base prep/handoff overhead.
 */
export function estimateEtaMinutes(
  distanceKm: number,
  vehicle: VehicleType = 'motorcycle',
  basePrepMinutes = 10
): number {
  const speed = VEHICLE_SPEED_KMH[vehicle] ?? 28;
  const travelMinutes = (Math.max(distanceKm, 0.2) / speed) * 60;
  return Math.max(8, Math.round(basePrepMinutes + travelMinutes));
}

export const DEFAULT_PRICING_RULES: DeliveryPricingRules = {
  baseFeeEgp: 15,
  includedBaseKm: 2,
  perKmFeeEgp: 4,
  minFeeEgp: 15,
  maxFeeEgp: 0,
  driverSharePct: 80,
  driverFixedBonusEgp: 0,
  roadFallbackFactor: 1.32,
  applyStoreBaseOverride: false,
  settlementCycleDefault: 'weekly',
};

/**
 * Calculates distance-based delivery fee (legacy quick helper).
 */
export function calculateDeliveryFee(distanceKm: number, baseFee = 15): number {
  const fee = baseFee + Math.max(0, distanceKm) * 4;
  return Math.round(fee);
}

/**
 * Calculates full delivery fee and driver/platform commission split from road distance & admin rules.
 */
export function calculateDeliveryPriceFromDistance(
  route: Pick<RouteDistanceResult, 'distanceKm' | 'durationMinutes' | 'straightLineKm' | 'source'>,
  rules: DeliveryPricingRules,
  options?: {
    storeBaseFeeOverride?: number | null;
    zoneBaseFeeOverride?: number | null;
    surgeMultiplier?: number;
  }
): OrderPricingBreakdown {
  const safeBase =
    options?.zoneBaseFeeOverride ??
    (rules.applyStoreBaseOverride && options?.storeBaseFeeOverride != null
      ? options.storeBaseFeeOverride
      : rules.baseFeeEgp);

  const includedKm = Math.max(0, rules.includedBaseKm);
  const extraKm = Math.max(0, roundTo(route.distanceKm - includedKm, 2));
  const distanceFeeEgp = roundTo(extraKm * Math.max(0, rules.perKmFeeEgp), 2);
  const surgeMultiplier = Math.max(1, options?.surgeMultiplier ?? 1);
  const rawFee = Math.round((safeBase + distanceFeeEgp) * surgeMultiplier);

  const minApplied = Math.max(Math.max(0, rules.minFeeEgp), rawFee);
  const deliveryFeeEgp =
    rules.maxFeeEgp > 0 ? Math.min(rules.maxFeeEgp, minApplied) : minApplied;

  const shareRatio = Math.min(1, Math.max(0, rules.driverSharePct / 100));
  const driverDeliveryShare = roundTo(deliveryFeeEgp * shareRatio, 2);
  const driverPayoutEgp = roundTo(
    driverDeliveryShare + Math.max(0, rules.driverFixedBonusEgp),
    2
  );
  const platformFeeEgp = roundTo(Math.max(0, deliveryFeeEgp - driverDeliveryShare), 2);

  return {
    routeDistanceKm: roundTo(route.distanceKm, 2),
    routeDurationMinutes: Math.max(1, Math.round(route.durationMinutes)),
    straightLineKm: roundTo(route.straightLineKm, 2),
    routeSource: route.source,
    baseFeeEgp: safeBase,
    includedBaseKm: includedKm,
    extraKm,
    perKmFeeEgp: rules.perKmFeeEgp,
    distanceFeeEgp,
    surgeMultiplier,
    deliveryFeeEgp,
    driverSharePct: rules.driverSharePct,
    driverPayoutEgp,
    platformFeeEgp,
  };
}

export interface DriverScoreInput {
  driverLoc: Coordinates;
  storeLoc: Coordinates;
  customerLoc: Coordinates;
  rating: number;
  vehicleType: VehicleType;
  heavyOrder?: boolean;
  basePrepMinutes?: number;
}

export interface DriverScoreResult {
  score: number;
  distanceToStoreKm: number;
  distanceToCustomerKm: number;
  totalTripKm: number;
  etaMinutes: number;
}

/**
 * Scores a delivery driver candidate (lower score is better).
 * Actual GPS proximity to the pickup store is strictly primary;
 * rating acts only as a gentle tie-breaker (~0.05 km max), and bicycles
 * are penalized only when carrying heavy (>5 kg) orders.
 */
export function scoreDriverCandidate(input: DriverScoreInput): DriverScoreResult {
  const distanceToStoreKm = haversineDistanceKm(input.driverLoc, input.storeLoc);
  const distanceToCustomerKm = haversineDistanceKm(input.driverLoc, input.customerLoc);
  const storeToCustomerKm = haversineDistanceKm(input.storeLoc, input.customerLoc);
  const totalTripKm = roundTo(distanceToStoreKm + storeToCustomerKm, 2);

  const clampedRating = Math.min(5, Math.max(0, input.rating));
  const ratingTieBreaker = roundTo((5 - clampedRating) * 0.05, 3);
  const heavyPenalty = input.heavyOrder && input.vehicleType === 'bicycle' ? 2.0 : 0;

  const score = roundTo(distanceToStoreKm + ratingTieBreaker + heavyPenalty, 3);

  const etaMinutes = estimateEtaMinutes(
    totalTripKm,
    input.vehicleType,
    input.basePrepMinutes ?? 10
  );

  return {
    score,
    distanceToStoreKm,
    distanceToCustomerKm,
    totalTripKm,
    etaMinutes,
  };
}

/**
 * Spatial grid cell indexing for O(1) multi-driver lookup before Haversine ranking
 * (mirrors PostGIS ST_SnapToGrid / H3 coarse bucketing for Phase 2+ horizontal scale).
 */
export function encodeSpatialCell(
  lat: number,
  lng: number,
  cellSizeDeg = 0.02
): string {
  const row = Math.floor(lat / cellSizeDeg);
  const col = Math.floor(lng / cellSizeDeg);
  return `${row}:${col}`;
}

export function getNeighborSpatialCells(
  lat: number,
  lng: number,
  cellSizeDeg = 0.02
): string[] {
  const row = Math.floor(lat / cellSizeDeg);
  const col = Math.floor(lng / cellSizeDeg);
  const cells: string[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      cells.push(`${row + dr}:${col + dc}`);
    }
  }
  return cells;
}
