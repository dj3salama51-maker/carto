import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../../core/auth.js';
import type { NotificationsService } from './notifications.service.js';

export function createNotificationsRouter(
  notificationsService: NotificationsService
): Router {
  const router = Router();

  router.get('/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const data = notificationsService.listForUser(req.auth!.userId);
    res.json(data);
  });

  router.post(
    '/notifications/read-all',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      notificationsService.markAllRead(req.auth!.userId);
      res.json({ ok: true });
    }
  );

  return router;
}
