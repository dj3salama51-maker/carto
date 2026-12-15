import crypto from 'node:crypto';
import { haversineDistanceKm, type DeliveryZone } from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';
import type { EventBus } from '../../core/events.js';

interface ZoneRow {
  id: string;
  name_ar: string;
  name_en: string;
  city: string;
  center_lat: number;
  center_lng: number;
  radius_km: number;
  surge_multiplier: number;
  base_fee_override: number | null;
  is_active: number;
  created_at: string;
}

function mapZoneRow(r: ZoneRow): DeliveryZone {
  return {
    id: r.id,
    nameAr: r.name_ar,
    nameEn: r.name_en,
    city: r.city,
    centerLat: r.center_lat,
    centerLng: r.center_lng,
    radiusKm: r.radius_km,
    surgeMultiplier: r.surge_multiplier,
    baseFeeOverride: r.base_fee_override ?? null,
    isActive: r.is_active === 1,
    createdAt: r.created_at,
  };
}

export class ZonesService {
  constructor(
    private readonly db: CartoDb,
    private readonly events: EventBus
  ) {}

  listZones(activeOnly = false): DeliveryZone[] {
    const sql = activeOnly
      ? 'SELECT * FROM delivery_zones WHERE is_active = 1 ORDER BY created_at ASC'
      : 'SELECT * FROM delivery_zones ORDER BY created_at ASC';
    const rows = this.db.prepare(sql).all() as unknown as ZoneRow[];
    return rows.map(mapZoneRow);
  }

  getZoneById(id: string): DeliveryZone | null {
    const row = this.db
      .prepare('SELECT * FROM delivery_zones WHERE id = ?')
      .get(id) as ZoneRow | undefined;
    return row ? mapZoneRow(row) : null;
  }

  detectZone(lat: number, lng: number): DeliveryZone | null {
    const active = this.listZones(true);
    let best: { zone: DeliveryZone; distKm: number } | null = null;
    for (const z of active) {
      const distKm = haversineDistanceKm(
        { lat, lng },
        { lat: z.centerLat, lng: z.centerLng }
      );
      if (distKm <= z.radiusKm && (!best || distKm < best.distKm)) {
        best = { zone: z, distKm };
      }
    }
    return best ? best.zone : null;
  }

  createZone(input: {
    nameAr: string;
    nameEn: string;
    city?: string;
    centerLat: number;
    centerLng: number;
    radiusKm?: number;
    surgeMultiplier?: number;
    baseFeeOverride?: number | null;
    isActive?: boolean;
  }): DeliveryZone {
    const id = `zone-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO delivery_zones (
          id, name_ar, name_en, city, center_lat, center_lng, radius_km,
          surge_multiplier, base_fee_override, is_active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.nameAr.trim(),
        input.nameEn.trim(),
        (input.city ?? 'Cairo').trim(),
        input.centerLat,
        input.centerLng,
        input.radiusKm ?? 4,
        input.surgeMultiplier ?? 1,
        input.baseFeeOverride ?? null,
        input.isActive === false ? 0 : 1,
        now
      );
    const created = this.getZoneById(id)!;
    this.events.emit('zone:updated', { zone: created });
    return created;
  }

  updateZone(
    id: string,
    patch: Partial<{
      nameAr: string;
      nameEn: string;
      city: string;
      centerLat: number;
      centerLng: number;
      radiusKm: number;
      surgeMultiplier: number;
      baseFeeOverride: number | null;
      isActive: boolean;
    }>
  ): DeliveryZone | null {
    const current = this.getZoneById(id);
    if (!current) return null;

    this.db
      .prepare(`
        UPDATE delivery_zones
        SET name_ar = ?, name_en = ?, city = ?, center_lat = ?, center_lng = ?,
            radius_km = ?, surge_multiplier = ?, base_fee_override = ?, is_active = ?
        WHERE id = ?
      `)
      .run(
        patch.nameAr ?? current.nameAr,
        patch.nameEn ?? current.nameEn,
        patch.city ?? current.city,
        patch.centerLat ?? current.centerLat,
        patch.centerLng ?? current.centerLng,
        patch.radiusKm ?? current.radiusKm,
        patch.surgeMultiplier ?? current.surgeMultiplier,
        patch.baseFeeOverride !== undefined
          ? patch.baseFeeOverride
          : current.baseFeeOverride,
        patch.isActive !== undefined
          ? patch.isActive
            ? 1
            : 0
          : current.isActive
          ? 1
          : 0,
        id
      );
    const updated = this.getZoneById(id)!;
    this.events.emit('zone:updated', { zone: updated });
    return updated;
  }

  deleteZone(id: string): boolean {
    const existing = this.getZoneById(id);
    if (!existing) return false;
    this.db.prepare('DELETE FROM delivery_zones WHERE id = ?').run(id);
    this.events.emit('zone:updated', { zone: null, deletedZoneId: id });
    return true;
  }
}
