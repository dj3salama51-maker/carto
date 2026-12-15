import crypto from 'node:crypto';
import type { AppNotification } from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';
import type { EventBus } from '../../core/events.js';

interface NotificationRow {
  id: string;
  user_id: string;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  kind: AppNotification['kind'];
  order_id: string | null;
  is_read: number;
  created_at: string;
}

function mapNotificationRow(r: NotificationRow): AppNotification {
  return {
    id: r.id,
    userId: r.user_id,
    titleAr: r.title_ar,
    titleEn: r.title_en,
    bodyAr: r.body_ar,
    bodyEn: r.body_en,
    kind: r.kind,
    orderId: r.order_id,
    isRead: r.is_read === 1,
    createdAt: r.created_at,
  };
}

export class NotificationsService {
  constructor(
    private readonly db: CartoDb,
    private readonly events: EventBus
  ) {}

  notify(
    userId: string,
    input: {
      titleAr: string;
      titleEn: string;
      bodyAr: string;
      bodyEn: string;
      kind?: AppNotification['kind'];
      orderId?: string | null;
    }
  ): AppNotification {
    const id = `notif-${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const kind = input.kind ?? 'order';
    const orderId = input.orderId ?? null;

    this.db
      .prepare(`
        INSERT INTO notifications (
          id, user_id, title_ar, title_en, body_ar, body_en, kind, order_id, is_read, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `)
      .run(
        id,
        userId,
        input.titleAr,
        input.titleEn,
        input.bodyAr,
        input.bodyEn,
        kind,
        orderId,
        now
      );

    const notification: AppNotification = {
      id,
      userId,
      titleAr: input.titleAr,
      titleEn: input.titleEn,
      bodyAr: input.bodyAr,
      bodyEn: input.bodyEn,
      kind,
      orderId,
      isRead: false,
      createdAt: now,
    };

    this.events.emit('notification:new', { notification });
    return notification;
  }

  listForUser(userId: string, limit = 30): { notifications: AppNotification[]; unreadCount: number } {
    const rows = this.db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(userId, limit) as unknown as NotificationRow[];
    const unreadRow = this.db
      .prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(userId) as { count: number };

    return {
      notifications: rows.map(mapNotificationRow),
      unreadCount: unreadRow.count,
    };
  }

  markAllRead(userId: string): void {
    this.db
      .prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0')
      .run(userId);
  }
}
