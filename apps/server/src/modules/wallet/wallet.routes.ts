import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../../core/auth.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { OrdersService } from '../orders/orders.service.js';
import type { WalletService } from './wallet.service.js';

const adminTopUpSchema = z.object({
  userId: z.string().min(1).optional(),
  amount: z.number().positive().max(50000),
  note: z.string().max(120).optional(),
});

const redeemSchema = z.object({
  points: z.number().int().min(100),
});

const topUpRequestSchema = z.object({
  amount: z.number().positive().max(50000),
  method: z.enum(['instapay', 'vodafone_cash', 'orange_cash', 'etisalat_cash', 'bank']),
  referenceCode: z.string().min(4).max(80),
  senderInfo: z.string().max(120).optional(),
});

const processTopUpSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  adminNote: z.string().max(200).optional(),
});

const paymentConfigSchema = z.object({
  instapayHandle: z.string().max(120).optional(),
  instapayLink: z.string().max(240).optional(),
  instapayReceiverName: z.string().max(120).optional(),
  regenerateWebhookSecret: z.boolean().optional(),
  vodafoneCashNumber: z.string().max(40).optional(),
  bankAccountInfo: z.string().max(240).optional(),
  minTopUpEgp: z.number().min(5).max(1000).optional(),
});

const instapayWebhookSchema = z.object({
  secret: z.string().min(4).optional(),
  amount: z.number().positive().max(100000).optional(),
  referenceCode: z.string().max(80).optional(),
  senderInfo: z.string().max(120).optional(),
  rawText: z.string().max(1000).optional(),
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
  notificationsService: NotificationsService,
  allowDemoTopUp = false,
  ordersService?: OrdersService
): Router {
  const router = Router();

  router.get('/wallet', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ wallet: walletService.getWallet(req.auth!.userId) });
  });

  router.get('/wallet/payment-config', (_req, res) => {
    res.json({ config: walletService.getPaymentConfig() });
  });

  router.get('/wallet/topup-requests', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ requests: walletService.listTopUpRequestsForUser(req.auth!.userId) });
  });

  router.post('/wallet/topup-request', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = topUpRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Valid amount, method, and transfer reference number are required',
      });
      return;
    }

    try {
      const request = walletService.submitTopUpRequest(req.auth!.userId, parsed.data);
      notificationsService.notify(req.auth!.userId, {
        titleAr: 'تم استلام طلب شحن المحفظة ⏳',
        titleEn: 'Top-Up Request Received ⏳',
        bodyAr: `طلب شحن ${request.amount} ج.م (مرجع ${request.referenceCode}) قيد المراجعة وسيُضاف فور التحقق.`,
        bodyEn: `Top-up of ${request.amount} EGP (Ref ${request.referenceCode}) is pending verification.`,
        kind: 'wallet',
      });
      res.status(201).json({ request });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Direct instant top-up is restricted to Admin credits (or SEED_DEMO_DATA=true test mode)
  router.post('/wallet/topup', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.auth!.role !== 'admin' && !allowDemoTopUp) {
      res.status(403).json({
        error: 'Direct self-topup is disabled in production. Submit a transfer verification request or pay via gateway.',
      });
      return;
    }
    const parsed = adminTopUpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid top-up amount required (1-50000)' });
      return;
    }
    const targetUserId =
      req.auth!.role === 'admin' && parsed.data.userId
        ? parsed.data.userId
        : req.auth!.userId;
    try {
      const wallet = walletService.topUp(targetUserId, parsed.data.amount, parsed.data.note);
      notificationsService.notify(targetUserId, {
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

  // InstaPay Automated Notification / SMS Forwarder Webhook
  router.post('/webhooks/instapay', (req, res) => {
    const parsed = instapayWebhookSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid InstaPay webhook payload' });
      return;
    }

    const secret = String(
      req.headers['x-instapay-secret'] ??
        req.headers['x-carto-secret'] ??
        parsed.data.secret ??
        ''
    );

    try {
      const result = walletService.processInstaPayWebhook({
        secret,
        amount: parsed.data.amount,
        referenceCode: parsed.data.referenceCode,
        senderInfo: parsed.data.senderInfo,
        rawText: parsed.data.rawText,
      });

      if (result.matched && result.matchedType === 'order' && result.targetId) {
        ordersService?.notifyInstaPayAutoPaid(result.targetId, result.referenceCode);
      }

      res.json({ ok: true, result });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg.includes('secret') ? 401 : 400).json({ error: msg });
    }
  });

  // Payment Gateway Webhook (Paymob / Stripe)
  router.post('/webhooks/payment/:provider', (req, res) => {
    const provider = String(req.params.provider).toLowerCase();
    if (provider !== 'paymob' && provider !== 'stripe') {
      res.status(400).json({ error: 'Unsupported payment gateway' });
      return;
    }
    const userId = String(req.body?.userId ?? '');
    const amount = Number(req.body?.amount ?? 0);
    const txId = String(req.body?.transactionId ?? '');
    const sig = String(
      req.headers['x-carto-signature'] ??
        req.headers['stripe-signature'] ??
        req.body?.hmac ??
        ''
    );

    if (!userId || !Number.isFinite(amount) || amount <= 0 || !txId) {
      res.status(400).json({ error: 'Invalid gateway webhook payload' });
      return;
    }

    try {
      const wallet = walletService.processGatewayWebhook(provider, {
        userId,
        amount,
        gatewayTransactionId: txId,
        rawBody: JSON.stringify(req.body),
        signature: sig,
      });
      res.json({ ok: true, wallet });
    } catch (err) {
      res.status(401).json({ error: (err as Error).message });
    }
  });

  // Admin Top-Up Verification & Receiving Accounts Configuration
  router.get(
    '/admin/topups',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      res.json({ requests: walletService.listAllTopUpRequests() });
    }
  );

  router.patch(
    '/admin/topups/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = processTopUpSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid top-up decision payload' });
        return;
      }
      try {
        const request = walletService.processTopUpRequest(
          String(req.params.id),
          parsed.data.status,
          parsed.data.adminNote ?? ''
        );
        notificationsService.notify(request.userId, {
          titleAr:
            request.status === 'approved'
              ? 'تم تأكيد وشحن محفظتك ✅'
              : 'تعذّر تأكيد طلب الشحن ❌',
          titleEn:
            request.status === 'approved'
              ? 'Wallet Top-Up Approved ✅'
              : 'Top-Up Request Rejected ❌',
          bodyAr:
            request.status === 'approved'
              ? `تمت إضافة ${request.amount} ج.م بنجاح (مرجع ${request.referenceCode}).`
              : `تم رفض طلب الشحن (${request.referenceCode}): ${request.adminNote || 'تحقق من رقم المرجع'}.`,
          bodyEn:
            request.status === 'approved'
              ? `${request.amount} EGP credited (Ref ${request.referenceCode}).`
              : `Top-up (${request.referenceCode}) rejected: ${request.adminNote || 'Check reference'}.`,
          kind: 'wallet',
        });
        res.json({ request });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.get(
    '/admin/instapay-webhook-info',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const secret = walletService.getInstaPayWebhookSecret(true);
      const host = req.get('host');
      const proto = req.protocol;
      const webhookUrl = host
        ? `${proto}://${host}/api/webhooks/instapay`
        : '/api/webhooks/instapay';
      res.json({
        webhookUrl,
        secret,
        receipts: walletService.listInstaPayReceipts(30),
      });
    }
  );

  router.put(
    '/admin/payment-config',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = paymentConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payment configuration' });
        return;
      }
      if (parsed.data.regenerateWebhookSecret) {
        walletService.regenerateInstaPayWebhookSecret();
      }
      const cfg = walletService.updatePaymentConfig(parsed.data);
      res.json({ config: cfg, secret: walletService.getInstaPayWebhookSecret(true) });
    }
  );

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
