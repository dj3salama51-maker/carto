import {
  estimateEtaMinutes,
  roundTo,
  scoreDriverCandidate,
  type Coordinates,
  type DriverMatchCandidate,
  type DriverProfile,
  type GpsSource,
  type VehicleType,
} from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';
import { DRIVER_OFFSETS, STORE_OFFSETS } from '../../core/db/seed.js';
import type { EventBus } from '../../core/events.js';
import type { RoutingService } from './routing.service.js';

const LIVE_GPS_TTL_MS = 10 * 60 * 1000;

interface DriverJoinRow {
  user_id: string;
  name: string;
  phone: string;
  email: string;
  vehicle_type: VehicleType;
  plate_number: string;
  is_online: number;
  is_available: number;
  lat: number;
  lng: number;
  heading: number;
  speed_kmh: number;
  rating: number;
  completed_trips: number;
  total_earnings: number;
  gps_source?: GpsSource;
  last_live_gps_at?: string | null;
  updated_at: string;
}

function mapDriverRow(row: DriverJoinRow): DriverProfile {
  return {
    userId: row.user_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    vehicleType: row.vehicle_type,
    plateNumber: row.plate_number,
    isOnline: row.is_online === 1,
    isAvailable: row.is_available === 1,
    lat: row.lat,
    lng: row.lng,
    heading: row.heading,
    speedKmh: row.speed_kmh,
    rating: row.rating,
    completedTrips: row.completed_trips,
    totalEarnings: row.total_earnings,
    gpsSource: row.gps_source ?? 'stored',
    lastLiveGpsAt: row.last_live_gps_at ?? null,
    updatedAt: row.updated_at,
  };
}

export function isFreshLiveGps(driver: Pick<DriverProfile, 'gpsSource' | 'lastLiveGpsAt'>): boolean {
  if (driver.gpsSource !== 'live' || !driver.lastLiveGpsAt) return false;
  const ts = Date.parse(driver.lastLiveGpsAt);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts <= LIVE_GPS_TTL_MS;
}

export class GeoService {
  constructor(
    private readonly db: CartoDb,
    private readonly events: EventBus,
    private readonly routingService?: RoutingService
  ) {}

  listDrivers(options?: { onlineOnly?: boolean; availableOnly?: boolean }): DriverProfile[] {
    let sql = `
      SELECT d.*, u.name, u.phone, u.email
      FROM drivers d
      JOIN users u ON d.user_id = u.id
    `;
    const conditions: string[] = [];
    if (options?.onlineOnly) conditions.push('d.is_online = 1');
    if (options?.availableOnly) conditions.push('d.is_available = 1');
    if (conditions.length > 0) {
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }
    sql += ' ORDER BY d.is_online DESC, d.rating DESC';

    const rows = this.db.prepare(sql).all() as unknown as DriverJoinRow[];
    return rows.map(mapDriverRow);
  }

  getDriverProfile(driverId: string): DriverProfile | null {
    const row = this.db
      .prepare(`
        SELECT d.*, u.name, u.phone, u.email
        FROM drivers d
        JOIN users u ON d.user_id = u.id
        WHERE d.user_id = ?
      `)
      .get(driverId) as DriverJoinRow | undefined;

    return row ? mapDriverRow(row) : null;
  }

  updateDriverLocation(
    driverId: string,
    input: {
      lat: number;
      lng: number;
      heading?: number;
      speedKmh?: number;
      source?: 'live' | 'manual';
    }
  ): DriverProfile | null {
    const now = new Date().toISOString();
    const heading = input.heading ?? 0;
    const speedKmh = input.speedKmh ?? 0;
    const source: GpsSource = input.source === 'live' ? 'live' : 'manual';

    if (source === 'live') {
      this.db
        .prepare(`
          UPDATE drivers
          SET lat = ?, lng = ?, heading = ?, speed_kmh = ?,
              gps_source = 'live', last_live_gps_at = ?, updated_at = ?
          WHERE user_id = ?
        `)
        .run(input.lat, input.lng, heading, speedKmh, now, now, driverId);
    } else {
      this.db
        .prepare(`
          UPDATE drivers
          SET lat = ?, lng = ?, heading = ?, speed_kmh = ?,
              gps_source = 'manual', updated_at = ?
          WHERE user_id = ?
        `)
        .run(input.lat, input.lng, heading, speedKmh, now, driverId);
    }

    this.events.emit('driver:location', {
      driverId,
      lat: input.lat,
      lng: input.lng,
      heading,
      speedKmh,
      updatedAt: now,
    });

    return this.getDriverProfile(driverId);
  }

  updateDriverDuty(
    driverId: string,
    input: { isOnline?: boolean; isAvailable?: boolean; vehicleType?: VehicleType }
  ): DriverProfile | null {
    const current = this.getDriverProfile(driverId);
    if (!current) return null;

    const now = new Date().toISOString();
    const nextOnline = input.isOnline ?? current.isOnline;
    const nextAvailable = input.isAvailable ?? current.isAvailable;
    const nextVehicle = input.vehicleType ?? current.vehicleType;

    this.db
      .prepare(`
        UPDATE drivers
        SET is_online = ?, is_available = ?, vehicle_type = ?, updated_at = ?
        WHERE user_id = ?
      `)
      .run(nextOnline ? 1 : 0, nextAvailable ? 1 : 0, nextVehicle, now, driverId);

    const updated = this.getDriverProfile(driverId)!;
    this.events.emit('driver:status', { driver: updated });
    return updated;
  }

  findNearestDrivers(
    storeLoc: Coordinates,
    customerLoc: Coordinates,
    options?: {
      excludeDriverIds?: string[];
      heavyOrder?: boolean;
      basePrepMinutes?: number;
      limit?: number;
    }
  ): DriverMatchCandidate[] {
    const excludeSet = new Set(options?.excludeDriverIds ?? []);

    // Exclude drivers who already have an active or pending-acceptance order
    const busyRows = this.db
      .prepare(`
        SELECT DISTINCT driver_id
        FROM orders
        WHERE driver_id IS NOT NULL
          AND status IN ('assigned', 'accepted', 'preparing', 'picked_up', 'on_the_way')
      `)
      .all() as unknown as Array<{ driver_id: string }>;
    for (const row of busyRows) {
      excludeSet.add(row.driver_id);
    }

    // Fast bounding-box SQL pre-filter for 100k+ drivers, auto-widening if sparse
    let nearbyRows: DriverJoinRow[] = [];
    for (const degDelta of [0.15, 0.5]) {
      nearbyRows = this.db
        .prepare(`
          SELECT d.*, u.name, u.phone, u.email
          FROM drivers d
          JOIN users u ON d.user_id = u.id
          WHERE d.is_online = 1 AND d.is_available = 1
            AND d.lat BETWEEN ? AND ?
            AND d.lng BETWEEN ? AND ?
          LIMIT 250
        `)
        .all(
          storeLoc.lat - degDelta,
          storeLoc.lat + degDelta,
          storeLoc.lng - degDelta,
          storeLoc.lng + degDelta
        ) as unknown as DriverJoinRow[];
      if (nearbyRows.length >= 5) break;
    }

    const candidatesBase =
      nearbyRows.length > 0
        ? nearbyRows.map(mapDriverRow)
        : this.listDrivers({ onlineOnly: true, availableOnly: true });

    const eligible = candidatesBase.filter((d) => !excludeSet.has(d.userId));

    // Prioritize drivers actively streaming direct live GPS over stale stored/seed coordinates
    const livePool = eligible.filter((d) => isFreshLiveGps(d));
    const pool = livePool.length > 0 ? livePool : eligible;

    const scored: DriverMatchCandidate[] = pool.map((d) => {
      const result = scoreDriverCandidate({
        driverLoc: { lat: d.lat, lng: d.lng },
        storeLoc,
        customerLoc,
        rating: d.rating,
        vehicleType: d.vehicleType,
        heavyOrder: options?.heavyOrder,
        basePrepMinutes: options?.basePrepMinutes,
      });

      return {
        driverId: d.userId,
        name: d.name,
        phone: d.phone,
        vehicleType: d.vehicleType,
        plateNumber: d.plateNumber,
        rating: d.rating,
        lat: d.lat,
        lng: d.lng,
        distanceToStoreKm: result.distanceToStoreKm,
        distanceToCustomerKm: result.distanceToCustomerKm,
        totalTripKm: result.totalTripKm,
        etaMinutes: result.etaMinutes,
        score: result.score,
        gpsSource: d.gpsSource,
        lastLiveGpsAt: d.lastLiveGpsAt,
      };
    });

    scored.sort((a, b) => a.score - b.score);
    return scored.slice(0, options?.limit ?? 10);
  }

  /**
   * Refines top nearest driver candidates using actual road route distances (driver -> store -> customer).
   */
  async findNearestDriversByRoute(
    storeLoc: Coordinates,
    customerLoc: Coordinates,
    options?: {
      excludeDriverIds?: string[];
      heavyOrder?: boolean;
      basePrepMinutes?: number;
      limit?: number;
      roadFallbackFactor?: number;
    }
  ): Promise<DriverMatchCandidate[]> {
    const initial = this.findNearestDrivers(storeLoc, customerLoc, {
      ...options,
      limit: Math.max(5, options?.limit ?? 5),
    });

    if (!this.routingService || initial.length === 0) {
      return initial.slice(0, options?.limit ?? 10);
    }

    const storeToCustRoute = await this.routingService.getDrivingRoute(
      storeLoc,
      customerLoc,
      options?.roadFallbackFactor ?? 1.32
    );

    const refined = await Promise.all(
      initial.slice(0, 5).map(async (c) => {
        const toStoreRoute = await this.routingService!.getDrivingRoute(
          { lat: c.lat, lng: c.lng },
          storeLoc,
          options?.roadFallbackFactor ?? 1.32
        );
        const totalTripKm = roundTo(
          toStoreRoute.distanceKm + storeToCustRoute.distanceKm,
          2
        );
        const ratingTieBreaker = roundTo(
          (5 - Math.min(5, Math.max(0, c.rating))) * 0.05,
          3
        );
        const heavyPenalty =
          options?.heavyOrder && c.vehicleType === 'bicycle' ? 2.0 : 0;
        const score = roundTo(
          toStoreRoute.distanceKm + ratingTieBreaker + heavyPenalty,
          3
        );
        const etaMinutes = estimateEtaMinutes(
          totalTripKm,
          c.vehicleType,
          options?.basePrepMinutes ?? 10
        );

        return {
          ...c,
          distanceToStoreKm: toStoreRoute.distanceKm,
          totalTripKm,
          etaMinutes,
          score,
        };
      })
    );

    refined.sort((a, b) => a.score - b.score);
    return refined.slice(0, options?.limit ?? 10);
  }

  /**
   * Moves demo stores and demo drivers around a chosen GPS center so users anywhere
   * can test proximity & nearest-driver dispatch right in their neighborhood,
   * without overwriting drivers currently broadcasting real live GPS.
   */
  relocateDemoFleet(centerLat: number, centerLng: number): {
    storesUpdated: number;
    driversUpdated: number;
  } {
    const now = new Date().toISOString();
    let storesUpdated = 0;
    let driversUpdated = 0;

    const updateStore = this.db.prepare(
      'UPDATE stores SET lat = ?, lng = ? WHERE id = ?'
    );
    for (const offset of STORE_OFFSETS) {
      const res = updateStore.run(
        centerLat + offset.dLat,
        centerLng + offset.dLng,
        offset.id
      );
      storesUpdated += Number(res.changes ?? 0);
    }

    const updateDriver = this.db.prepare(
      "UPDATE drivers SET lat = ?, lng = ?, gps_source = 'stored', updated_at = ? WHERE user_id = ?"
    );
    for (const offset of DRIVER_OFFSETS) {
      const profile = this.getDriverProfile(offset.id);
      if (profile && isFreshLiveGps(profile)) {
        continue;
      }
      const lat = centerLat + offset.dLat;
      const lng = centerLng + offset.dLng;
      const res = updateDriver.run(lat, lng, now, offset.id);
      if (Number(res.changes ?? 0) > 0) {
        driversUpdated += 1;
        this.events.emit('driver:location', {
          driverId: offset.id,
          lat,
          lng,
          heading: 0,
          speedKmh: 0,
          updatedAt: now,
        });
      }
    }

    return { storesUpdated, driversUpdated };
  }
}
