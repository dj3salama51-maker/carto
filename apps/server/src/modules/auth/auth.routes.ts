import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { UserProfile, UserRole } from '@carto/shared';
import {
  hashPassword,
  requireAuth,
  signToken,
  verifyPassword,
  type AuthenticatedRequest,
} from '../../core/auth.js';
import type { CartoDb } from '../../core/db/database.js';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
  name: z.string().min(2),
  phone: z.string().min(5).default('+201000000000'),
  role: z.enum(['customer', 'driver']).default('customer'),
  lang: z.enum(['ar', 'en']).default('ar'),
  vehicleType: z.enum(['motorcycle', 'car', 'bicycle']).optional(),
  plateNumber: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const updateLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().max(240).default(''),
});

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  phone: string;
  role: UserRole;
  lang: 'ar' | 'en';
  store_id?: string | null;
  created_at: string;
  last_lat?: number | null;
  last_lng?: number | null;
  last_address?: string | null;
}

function toUserProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone,
    role: row.role,
    lang: row.lang,
    storeId: row.store_id ?? null,
    createdAt: row.created_at,
    lastLat: row.last_lat ?? null,
    lastLng: row.last_lng ?? null,
    lastAddress: row.last_address || null,
  };
}

const updatePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6).max(120),
});

export function createAuthRouter(db: CartoDb): Router {
  const router = Router();

  router.post('/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
      return;
    }

    const data = parsed.data;
    const normalizedEmail = data.email.toLowerCase().trim();
    const exists = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(normalizedEmail);
    if (exists) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }

    const id = `user-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const passwordHash = hashPassword(data.password);

    db.prepare(`
      INSERT INTO users (id, email, password_hash, name, phone, role, lang, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, normalizedEmail, passwordHash, data.name, data.phone, data.role, data.lang, now);

    if (data.role === 'customer') {
      db.prepare(`
        INSERT INTO user_preferences (
          user_id, favorite_categories_json, preferred_tags_json, price_tier, delivery_priority, dietary_notes, updated_at
        ) VALUES (?, '[]', '[]', 'balanced', 'balanced', '', ?)
      `).run(id, now);
    } else if (data.role === 'driver') {
      db.prepare(`
        INSERT INTO drivers (
          user_id, vehicle_type, plate_number, is_online, is_available, lat, lng,
          heading, speed_kmh, rating, completed_trips, total_earnings, updated_at
        ) VALUES (?, ?, ?, 1, 1, ?, ?, 0, 0, 5.0, 0, 0, ?)
      `).run(
        id,
        data.vehicleType ?? 'motorcycle',
        data.plateNumber ?? `CR-${Math.floor(1000 + Math.random() * 9000)}`,
        data.lat ?? 30.0444,
        data.lng ?? 31.2357,
        now
      );
    }

    const user: UserProfile = {
      id,
      email: normalizedEmail,
      name: data.name,
      phone: data.phone,
      role: data.role,
      lang: data.lang,
      createdAt: now,
    };

    const token = signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      storeId: user.storeId ?? null,
    });

    res.status(201).json({ token, user });
  });

  router.post('/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid credentials payload' });
      return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase().trim();
    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(normalizedEmail) as UserRow | undefined;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const user = toUserProfile(row);
    const token = signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      storeId: user.storeId ?? null,
    });

    res.json({ token, user });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(req.auth!.userId) as UserRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: toUserProfile(row) });
  });

  router.put('/me/location', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = updateLocationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid location payload' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE users
      SET last_lat = ?, last_lng = ?, last_address = ?, last_location_updated_at = ?
      WHERE id = ?
    `).run(
      parsed.data.lat,
      parsed.data.lng,
      parsed.data.address.trim(),
      now,
      req.auth!.userId
    );
    const row = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(req.auth!.userId) as unknown as UserRow;
    res.json({ user: toUserProfile(row) });
  });

  router.put('/me/password', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = updatePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'New password must be at least 6 characters' });
      return;
    }
    const row = db
      .prepare('SELECT id, password_hash FROM users WHERE id = ?')
      .get(req.auth!.userId) as { id: string; password_hash: string } | undefined;
    if (!row || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(parsed.data.newPassword),
      row.id
    );
    res.json({ ok: true });
  });

  router.get('/demo-accounts', (_req, res) => {
    const rows = db
      .prepare(
        "SELECT id, email, name, role FROM users WHERE email LIKE '%@carto.app' ORDER BY role, email"
      )
      .all() as Array<{ id: string; email: string; name: string; role: UserRole }>;
    res.json({ accounts: rows });
  });

  return router;
}
