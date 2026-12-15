import type { Coordinates, VehicleType } from './types.js';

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

/**
 * Calculates distance-based delivery fee.
 */
export function calculateDeliveryFee(distanceKm: number, baseFee = 15): number {
  const fee = baseFee + Math.max(0, distanceKm) * 4;
  return Math.round(fee);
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
  totalTripKm: number;
  etaMinutes: number;
}

/**
 * Scores a delivery driver candidate (lower score is better).
 * Balances driver proximity to the store, full trip distance, driver rating, and vehicle suitability.
 */
export function scoreDriverCandidate(input: DriverScoreInput): DriverScoreResult {
  const distanceToStoreKm = haversineDistanceKm(input.driverLoc, input.storeLoc);
  const storeToCustomerKm = haversineDistanceKm(input.storeLoc, input.customerLoc);
  const totalTripKm = roundTo(distanceToStoreKm + storeToCustomerKm, 2);

  let vehiclePenalty = 0;
  if (input.heavyOrder && input.vehicleType === 'bicycle') {
    vehiclePenalty += 3.5;
  } else if (totalTripKm > 6 && input.vehicleType === 'bicycle') {
    vehiclePenalty += 2.2;
  } else if (input.vehicleType === 'motorcycle') {
    vehiclePenalty -= 0.15;
  }

  // Lower score wins: distance to store has strongest weight, moderated by driver rating.
  const score = roundTo(
    distanceToStoreKm * 0.65 +
      totalTripKm * 0.25 -
      input.rating * 0.35 +
      vehiclePenalty,
    3
  );

  const etaMinutes = estimateEtaMinutes(
    totalTripKm,
    input.vehicleType,
    input.basePrepMinutes ?? 10
  );

  return {
    score,
    distanceToStoreKm,
    totalTripKm,
    etaMinutes,
  };
}
