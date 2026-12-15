import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../../core/auth.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { WalletService } from './wallet.service.js';

const topUpSchema = z.object({
  amount: z.number().positive().max(20000),
});

const redeemSchema = z.object({
  points: z.number().int().min(100),
});

const payoutRequestSchema = z.object({
  amount: z.number().min(50).max(50000),
  method: z.enum(['instapay', 'vodafone_cash', 'bank']).default('instapay'),
  note: z.string().max(160).optional(),
});

const updatePayoutSchema = z.object({
  status: z.enum(['pending', 'approved', 'paid', 'rejected']),
});

export function createWalletRouter(
  walletService: WalletService,
  notificationsService: NotificationsService
): Router {
  const router = Router();

  router.get('/wallet', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ wallet: walletService.getWallet(req.auth!.userId) });
  });

  router.post('/wallet/topup', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = topUpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid top-up amount required (1-20000)' });
      return;
    }
    try {
      const wallet = walletService.topUp(req.auth!.userId, parsed.data.amount);
      notificationsService.notify(req.auth!.userId, {
        titleAr: 'تم شحن المحفظة 💳',
        titleEn: 'Wallet Topped Up 💳',
        bodyAr: `تمت إضافة ${parsed.data.amount} ج.م إلى رصيدك بنجاح.`,
        bodyEn: `${parsed.data.amount} EGP added to your Carto Wallet.`,
        kind: 'wallet',
      });
      res.json({ wallet });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/wallet/redeem', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = redeemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid points integer (>=100) required' });
      return;
    }
    try {
      const result = walletService.redeemPoints(
        req.auth!.userId,
        parsed.data.points
      );
      notificationsService.notify(req.auth!.userId, {
        titleAr: 'تم استبدال نقاط الولاء ✨',
        titleEn: 'Loyalty Points Redeemed ✨',
        bodyAr: `تم تحويل ${parsed.data.points} نقطة إلى ${result.creditedEgp} ج.م في محفظتك.`,
        bodyEn: `Redeemed ${parsed.data.points} points for ${result.creditedEgp} EGP.`,
        kind: 'wallet',
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get(
    '/drivers/me/payouts',
    requireAuth,
    requireRole('driver'),
    (req: AuthenticatedRequest, res) => {
      res.json(walletService.listDriverPayouts(req.auth!.userId));
    }
  );

  router.post(
    '/drivers/me/payout',
    requireAuth,
    requireRole('driver'),
    (req: AuthenticatedRequest, res) => {
      const parsed = payoutRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Minimum payout is 50 EGP' });
        return;
      }
      try {
        const payout = walletService.requestDriverPayout(
          req.auth!.userId,
          parsed.data.amount,
          parsed.data.method,
          parsed.data.note ?? ''
        );
        notificationsService.notify(req.auth!.userId, {
          titleAr: 'تم تسجيل طلب سحب الأرباح 💸',
          titleEn: 'Payout Request Submitted 💸',
          bodyAr: `طلب سحب ${payout.amount} ج.م عبر ${payout.method} قيد المراجعة.`,
          bodyEn: `Payout request for ${payout.amount} EGP via ${payout.method} is pending review.`,
          kind: 'payout',
        });
        res.status(201).json({
          payout,
          balance: walletService.getDriverAvailableBalance(req.auth!.userId),
        });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.get(
    '/admin/payouts',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      res.json({ payouts: walletService.listAllPayouts() });
    }
  );

  router.patch(
    '/admin/payouts/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = updatePayoutSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payout status' });
        return;
      }
      const payout = walletService.updatePayoutStatus(
        String(req.params.id),
        parsed.data.status
      );
      if (!payout) {
        res.status(404).json({ error: 'Payout not found' });
        return;
      }
      notificationsService.notify(payout.driverId, {
        titleAr:
          payout.status === 'paid'
            ? 'تم تحويل أرباحك ✅'
            : payout.status === 'rejected'
            ? 'تم رفض طلب السحب'
            : 'تحديث حالة طلب السحب',
        titleEn: `Payout ${payout.status}`,
        bodyAr: `طلب السحب ${payout.id} بمبلغ ${payout.amount} ج.م: ${payout.status}`,
        bodyEn: `Payout ${payout.id} (${payout.amount} EGP) is now ${payout.status}.`,
        kind: 'payout',
      });
      res.json({ payout });
    }
  );

  return router;
}
