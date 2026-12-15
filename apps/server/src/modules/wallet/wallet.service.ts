import crypto from 'node:crypto';
import type {
  DriverPayout,
  PaymentReceivingConfig,
  WalletSummary,
  WalletTopUpRequest,
  WalletTransaction,
} from '@carto/shared';
import { config } from '../../core/config.js';
import type { CartoDb } from '../../core/db/database.js';
import type { EventBus } from '../../core/events.js';

interface WalletRow {
  user_id: string;
  balance: number;
  loyalty_points: number;
  lifetime_earned: number;
  updated_at: string;
}

interface WalletTxRow {
  id: string;
  user_id: string;
  type: WalletTransaction['type'];
  amount: number;
  points_delta: number;
  description_ar: string;
  description_en: string;
  order_id: string | null;
  created_at: string;
}

interface PayoutRow {
  id: string;
  driver_id: string;
  driver_name?: string;
  amount: number;
  status: DriverPayout['status'];
  method: DriverPayout['method'];
  note: string;
  created_at: string;
  processed_at: string | null;
}

interface TopUpRequestRow {
  id: string;
  user_id: string;
  user_name?: string;
  user_phone?: string;
  amount: number;
  method: WalletTopUpRequest['method'];
  reference_code: string;
  sender_info: string;
  status: WalletTopUpRequest['status'];
  admin_note: string;
  created_at: string;
  processed_at: string | null;
}

function mapTx(r: WalletTxRow): WalletTransaction {
  return {
    id: r.id,
    userId: r.user_id,
    type: r.type,
    amount: r.amount,
    pointsDelta: r.points_delta,
    descriptionAr: r.description_ar,
    descriptionEn: r.description_en,
    orderId: r.order_id,
    createdAt: r.created_at,
  };
}

function mapPayout(r: PayoutRow): DriverPayout {
  return {
    id: r.id,
    driverId: r.driver_id,
    driverName: r.driver_name,
    amount: r.amount,
    status: r.status,
    method: r.method,
    note: r.note,
    createdAt: r.created_at,
    processedAt: r.processed_at,
  };
}

function mapTopUp(r: TopUpRequestRow): WalletTopUpRequest {
  return {
    id: r.id,
    userId: r.user_id,
    userName: r.user_name,
    userPhone: r.user_phone,
    amount: r.amount,
    method: r.method,
    referenceCode: r.reference_code,
    senderInfo: r.sender_info,
    status: r.status,
    adminNote: r.admin_note,
    createdAt: r.created_at,
    processedAt: r.processed_at,
  };
}

export class WalletService {
  constructor(
    private readonly db: CartoDb,
    private readonly events: EventBus
  ) {}

  ensureWallet(userId: string): void {
    const existing = this.db
      .prepare('SELECT user_id FROM wallets WHERE user_id = ?')
      .get(userId);
    if (!existing) {
      this.db
        .prepare(`
          INSERT OR IGNORE INTO wallets (user_id, balance, loyalty_points, lifetime_earned, updated_at)
          VALUES (?, 0, 0, 0, ?)
        `)
        .run(userId, new Date().toISOString());
    }
  }

  getWallet(userId: string): WalletSummary {
    this.ensureWallet(userId);
    const w = this.db
      .prepare('SELECT * FROM wallets WHERE user_id = ?')
      .get(userId) as unknown as WalletRow;
    const txs = this.db
      .prepare(
        'SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 30'
      )
      .all(userId) as unknown as WalletTxRow[];

    return {
      userId: w.user_id,
      balance: Math.round(w.balance * 100) / 100,
      loyaltyPoints: w.loyalty_points,
      lifetimeEarned: Math.round(w.lifetime_earned * 100) / 100,
      updatedAt: w.updated_at,
      transactions: txs.map(mapTx),
    };
  }

  private recordTx(input: {
    userId: string;
    type: WalletTransaction['type'];
    amount: number;
    pointsDelta: number;
    descriptionAr: string;
    descriptionEn: string;
    orderId?: string | null;
  }): void {
    this.db
      .prepare(`
        INSERT INTO wallet_transactions (
          id, user_id, type, amount, points_delta, description_ar, description_en, order_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        `wtx-${crypto.randomUUID().slice(0, 10)}`,
        input.userId,
        input.type,
        input.amount,
        input.pointsDelta,
        input.descriptionAr,
        input.descriptionEn,
        input.orderId ?? null,
        new Date().toISOString()
      );
  }

  topUp(userId: string, amount: number, refNote?: string): WalletSummary {
    if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
      throw new Error('Top-up amount must be between 1 and 50,000 EGP');
    }
    this.ensureWallet(userId);
    const now = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(`
          UPDATE wallets
          SET balance = balance + ?, lifetime_earned = lifetime_earned + ?, updated_at = ?
          WHERE user_id = ?
        `)
        .run(amount, amount, now, userId);

      this.recordTx({
        userId,
        type: 'topup',
        amount,
        pointsDelta: 0,
        descriptionAr: refNote
          ? `شحن محفظة Carto بمبلغ ${amount} ج.م (${refNote})`
          : `شحن محفظة Carto بمبلغ ${amount} ج.م`,
        descriptionEn: refNote
          ? `Carto Wallet top-up of ${amount} EGP (${refNote})`
          : `Carto Wallet top-up of ${amount} EGP`,
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const summary = this.getWallet(userId);
    this.events.emit('wallet:updated', { wallet: summary });
    return summary;
  }

  /**
   * Atomically debits customer wallet only if sufficient balance exists inside BEGIN IMMEDIATE.
   */
  debitForOrder(userId: string, amount: number, orderId: string): WalletSummary {
    this.ensureWallet(userId);
    const now = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const updateRes = this.db
        .prepare(`
          UPDATE wallets
          SET balance = balance - ?, updated_at = ?
          WHERE user_id = ? AND balance >= ?
        `)
        .run(amount, now, userId, amount);

      if (Number(updateRes.changes ?? 0) !== 1) {
        const w = this.db
          .prepare('SELECT balance FROM wallets WHERE user_id = ?')
          .get(userId) as { balance: number } | undefined;
        throw new Error(
          `Insufficient wallet balance (${Math.round((w?.balance ?? 0) * 100) / 100} EGP available)`
        );
      }

      this.recordTx({
        userId,
        type: 'order_payment',
        amount: -amount,
        pointsDelta: 0,
        descriptionAr: `دفع قيمة الطلب ${orderId} من المحفظة`,
        descriptionEn: `Paid order ${orderId} via Carto Wallet`,
        orderId,
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const summary = this.getWallet(userId);
    this.events.emit('wallet:updated', { wallet: summary });
    return summary;
  }

  refundForOrder(userId: string, amount: number, orderId: string): WalletSummary {
    this.ensureWallet(userId);
    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('UPDATE wallets SET balance = balance + ?, updated_at = ? WHERE user_id = ?')
        .run(amount, now, userId);

      this.recordTx({
        userId,
        type: 'refund',
        amount,
        pointsDelta: 0,
        descriptionAr: `استرداد قيمة الطلب الملغى ${orderId} للمحفظة`,
        descriptionEn: `Refund for cancelled order ${orderId}`,
        orderId,
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const summary = this.getWallet(userId);
    this.events.emit('wallet:updated', { wallet: summary });
    return summary;
  }

  awardLoyaltyPoints(userId: string, points: number, orderId: string): WalletSummary {
    if (points <= 0) return this.getWallet(userId);
    this.ensureWallet(userId);
    const now = new Date().toISOString();
    this.db
      .prepare(
        'UPDATE wallets SET loyalty_points = loyalty_points + ?, updated_at = ? WHERE user_id = ?'
      )
      .run(points, now, userId);

    this.recordTx({
      userId,
      type: 'loyalty_earn',
      amount: 0,
      pointsDelta: points,
      descriptionAr: `مكافأة ولاء +${points} نقطة عن الطلب ${orderId}`,
      descriptionEn: `Earned +${points} loyalty points from order ${orderId}`,
      orderId,
    });

    const summary = this.getWallet(userId);
    this.events.emit('wallet:updated', { wallet: summary });
    return summary;
  }

  redeemPoints(userId: string, points: number): { wallet: WalletSummary; creditedEgp: number } {
    if (!Number.isInteger(points) || points < 100 || points % 100 !== 0) {
      throw new Error('Redeemable points must be in multiples of 100');
    }
    this.ensureWallet(userId);
    const creditedEgp = (points / 100) * 25; // 100 points = 25 EGP
    const now = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const res = this.db
        .prepare(`
          UPDATE wallets
          SET loyalty_points = loyalty_points - ?, balance = balance + ?,
              lifetime_earned = lifetime_earned + ?, updated_at = ?
          WHERE user_id = ? AND loyalty_points >= ?
        `)
        .run(points, creditedEgp, creditedEgp, now, userId, points);

      if (Number(res.changes ?? 0) !== 1) {
        throw new Error('Not enough loyalty points to redeem');
      }

      this.recordTx({
        userId,
        type: 'loyalty_redeem',
        amount: creditedEgp,
        pointsDelta: -points,
        descriptionAr: `استبدال ${points} نقطة ولاء بمبلغ ${creditedEgp} ج.م`,
        descriptionEn: `Redeemed ${points} loyalty points for ${creditedEgp} EGP`,
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const wallet = this.getWallet(userId);
    this.events.emit('wallet:updated', { wallet });
    return { wallet, creditedEgp };
  }

  // ==================== REAL-MONEY RECEIVING CONFIG & TOP-UP VERIFICATION ====================

  getPaymentConfig(): PaymentReceivingConfig {
    const rows = this.db
      .prepare('SELECT key, value FROM system_settings')
      .all() as unknown as Array<{ key: string; value: string }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const minTopUp = Number(map.get('min_topup_egp') ?? '20');
    return {
      instapayHandle: map.get('instapay_handle') ?? '',
      vodafoneCashNumber: map.get('vodafone_cash_number') ?? '',
      bankAccountInfo: map.get('bank_account_info') ?? '',
      paymobEnabled: Boolean(config.paymobApiKey && config.paymobIntegrationId),
      stripeEnabled: Boolean(config.stripeSecretKey),
      minTopUpEgp: Number.isFinite(minTopUp) && minTopUp > 0 ? minTopUp : 20,
    };
  }

  updatePaymentConfig(patch: {
    instapayHandle?: string;
    vodafoneCashNumber?: string;
    bankAccountInfo?: string;
    minTopUpEgp?: number;
  }): PaymentReceivingConfig {
    const now = new Date().toISOString();
    const upsert = this.db.prepare(`
      INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `);
    if (patch.instapayHandle !== undefined) {
      upsert.run('instapay_handle', patch.instapayHandle.trim(), now);
    }
    if (patch.vodafoneCashNumber !== undefined) {
      upsert.run('vodafone_cash_number', patch.vodafoneCashNumber.trim(), now);
    }
    if (patch.bankAccountInfo !== undefined) {
      upsert.run('bank_account_info', patch.bankAccountInfo.trim(), now);
    }
    if (patch.minTopUpEgp !== undefined && patch.minTopUpEgp > 0) {
      upsert.run('min_topup_egp', String(Math.round(patch.minTopUpEgp)), now);
    }
    return this.getPaymentConfig();
  }

  submitTopUpRequest(
    userId: string,
    input: {
      amount: number;
      method: WalletTopUpRequest['method'];
      referenceCode: string;
      senderInfo?: string;
    }
  ): WalletTopUpRequest {
    const cfg = this.getPaymentConfig();
    if (!Number.isFinite(input.amount) || input.amount < cfg.minTopUpEgp || input.amount > 50000) {
      throw new Error(
        `Top-up amount must be between ${cfg.minTopUpEgp} and 50,000 EGP`
      );
    }

    const cleanRef = input.referenceCode.trim().toUpperCase();
    if (cleanRef.length < 4) {
      throw new Error('Valid transfer reference / transaction number is required');
    }

    const dup = this.db
      .prepare('SELECT id FROM wallet_topup_requests WHERE reference_code = ?')
      .get(cleanRef);
    if (dup) {
      throw new Error('This transfer reference number has already been submitted');
    }

    const id = `TOP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO wallet_topup_requests (
          id, user_id, amount, method, reference_code, sender_info, status, admin_note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', '', ?)
      `)
      .run(
        id,
        userId,
        Math.round(input.amount * 100) / 100,
        input.method,
        cleanRef,
        (input.senderInfo ?? '').trim(),
        now
      );

    const row = this.db
      .prepare(`
        SELECT r.*, u.name AS user_name, u.phone AS user_phone
        FROM wallet_topup_requests r
        JOIN users u ON r.user_id = u.id
        WHERE r.id = ?
      `)
      .get(id) as unknown as TopUpRequestRow;
    const reqObj = mapTopUp(row);
    this.events.emit('topup:updated', { topup: reqObj });
    return reqObj;
  }

  listTopUpRequestsForUser(userId: string): WalletTopUpRequest[] {
    const rows = this.db
      .prepare(`
        SELECT r.*, u.name AS user_name, u.phone AS user_phone
        FROM wallet_topup_requests r
        JOIN users u ON r.user_id = u.id
        WHERE r.user_id = ?
        ORDER BY r.created_at DESC
        LIMIT 30
      `)
      .all(userId) as unknown as TopUpRequestRow[];
    return rows.map(mapTopUp);
  }

  listAllTopUpRequests(limit = 100): WalletTopUpRequest[] {
    const rows = this.db
      .prepare(`
        SELECT r.*, u.name AS user_name, u.phone AS user_phone
        FROM wallet_topup_requests r
        JOIN users u ON r.user_id = u.id
        ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC
        LIMIT ?
      `)
      .all(limit) as unknown as TopUpRequestRow[];
    return rows.map(mapTopUp);
  }

  processTopUpRequest(
    requestId: string,
    status: 'approved' | 'rejected',
    adminNote = ''
  ): WalletTopUpRequest {
    const row = this.db
      .prepare('SELECT * FROM wallet_topup_requests WHERE id = ?')
      .get(requestId) as TopUpRequestRow | undefined;
    if (!row) {
      throw new Error('Top-up request not found');
    }
    if (row.status !== 'pending') {
      throw new Error(`Top-up request is already ${row.status}`);
    }

    const now = new Date().toISOString();
    this.ensureWallet(row.user_id);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const upd = this.db
        .prepare(`
          UPDATE wallet_topup_requests
          SET status = ?, admin_note = ?, processed_at = ?
          WHERE id = ? AND status = 'pending'
        `)
        .run(status, adminNote.trim(), now, requestId);

      if (Number(upd.changes ?? 0) !== 1) {
        throw new Error('Top-up request was already processed');
      }

      if (status === 'approved') {
        this.db
          .prepare(`
            UPDATE wallets
            SET balance = balance + ?, lifetime_earned = lifetime_earned + ?, updated_at = ?
            WHERE user_id = ?
          `)
          .run(row.amount, row.amount, now, row.user_id);

        this.recordTx({
          userId: row.user_id,
          type: 'topup',
          amount: row.amount,
          pointsDelta: 0,
          descriptionAr: `شحن فعلي معتمد (${row.method} • مرجع ${row.reference_code})`,
          descriptionEn: `Verified top-up (${row.method} • Ref ${row.reference_code})`,
        });
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (status === 'approved') {
      const wallet = this.getWallet(row.user_id);
      this.events.emit('wallet:updated', { wallet });
    }

    const updatedRow = this.db
      .prepare(`
        SELECT r.*, u.name AS user_name, u.phone AS user_phone
        FROM wallet_topup_requests r
        JOIN users u ON r.user_id = u.id
        WHERE r.id = ?
      `)
      .get(requestId) as unknown as TopUpRequestRow;
    const topup = mapTopUp(updatedRow);
    this.events.emit('topup:updated', { topup });
    return topup;
  }

  /**
   * Idempotent real payment-gateway webhook processor (Paymob / Stripe).
   */
  processGatewayWebhook(
    provider: 'paymob' | 'stripe',
    input: {
      userId: string;
      amount: number;
      gatewayTransactionId: string;
      rawBody: string;
      signature?: string;
    }
  ): WalletSummary {
    const secret =
      provider === 'paymob' ? config.paymobHmacSecret : config.stripeWebhookSecret;
    if (!secret) {
      throw new Error(`${provider.toUpperCase()} webhook secret is not configured`);
    }

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(input.rawBody)
      .digest('hex');
    if (!input.signature || input.signature !== expectedSig) {
      throw new Error('Invalid payment gateway signature');
    }

    const refCode = `${provider.toUpperCase()}-${input.gatewayTransactionId.trim()}`;
    const already = this.db
      .prepare('SELECT id FROM wallet_topup_requests WHERE reference_code = ?')
      .get(refCode);
    if (already) {
      return this.getWallet(input.userId);
    }

    const id = `GW-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    this.ensureWallet(input.userId);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(`
          INSERT INTO wallet_topup_requests (
            id, user_id, amount, method, reference_code, sender_info, status, admin_note, created_at, processed_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'approved', 'Auto-verified gateway webhook', ?, ?)
        `)
        .run(id, input.userId, input.amount, 'bank', refCode, provider, now, now);

      this.db
        .prepare(`
          UPDATE wallets
          SET balance = balance + ?, lifetime_earned = lifetime_earned + ?, updated_at = ?
          WHERE user_id = ?
        `)
        .run(input.amount, input.amount, now, input.userId);

      this.recordTx({
        userId: input.userId,
        type: 'topup',
        amount: input.amount,
        pointsDelta: 0,
        descriptionAr: `شحن إلكتروني فوري عبر ${provider} (${refCode})`,
        descriptionEn: `Gateway top-up via ${provider} (${refCode})`,
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const summary = this.getWallet(input.userId);
    this.events.emit('wallet:updated', { wallet: summary });
    return summary;
  }

  // ==================== DRIVER PAYOUTS ====================

  getDriverAvailableBalance(driverId: string): {
    totalEarnings: number;
    reservedOrPaid: number;
    availableForPayout: number;
  } {
    const drv = this.db
      .prepare('SELECT total_earnings FROM drivers WHERE user_id = ?')
      .get(driverId) as { total_earnings: number } | undefined;
    const totalEarnings = drv ? drv.total_earnings : 0;

    const sumRow = this.db
      .prepare(`
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM driver_payouts
        WHERE driver_id = ? AND status IN ('pending', 'approved', 'paid')
      `)
      .get(driverId) as { total: number };
    const reservedOrPaid = sumRow.total || 0;
    return {
      totalEarnings: Math.round(totalEarnings * 100) / 100,
      reservedOrPaid: Math.round(reservedOrPaid * 100) / 100,
      availableForPayout: Math.max(
        0,
        Math.round((totalEarnings - reservedOrPaid) * 100) / 100
      ),
    };
  }

  requestDriverPayout(
    driverId: string,
    amount: number,
    method: DriverPayout['method'],
    note = ''
  ): DriverPayout {
    if (!Number.isFinite(amount) || amount < 50) {
      throw new Error('Minimum payout withdrawal is 50 EGP');
    }

    const id = `pay-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const { availableForPayout } = this.getDriverAvailableBalance(driverId);
      if (amount > availableForPayout) {
        throw new Error(
          `Requested amount exceeds available balance (${availableForPayout} EGP)`
        );
      }

      this.db
        .prepare(`
          INSERT INTO driver_payouts (id, driver_id, amount, status, method, note, created_at)
          VALUES (?, ?, ?, 'pending', ?, ?, ?)
        `)
        .run(id, driverId, amount, method, note.trim(), now);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const row = this.db
      .prepare(`
        SELECT p.*, u.name AS driver_name
        FROM driver_payouts p
        JOIN users u ON p.driver_id = u.id
        WHERE p.id = ?
      `)
      .get(id) as unknown as PayoutRow;
    const payout = mapPayout(row);
    this.events.emit('payout:updated', { payout });
    return payout;
  }

  listDriverPayouts(driverId: string): {
    payouts: DriverPayout[];
    balance: ReturnType<WalletService['getDriverAvailableBalance']>;
  } {
    const rows = this.db
      .prepare(`
        SELECT p.*, u.name AS driver_name
        FROM driver_payouts p
        JOIN users u ON p.driver_id = u.id
        WHERE p.driver_id = ?
        ORDER BY p.created_at DESC
        LIMIT 50
      `)
      .all(driverId) as unknown as PayoutRow[];

    return {
      payouts: rows.map(mapPayout),
      balance: this.getDriverAvailableBalance(driverId),
    };
  }

  listAllPayouts(): DriverPayout[] {
    const rows = this.db
      .prepare(`
        SELECT p.*, u.name AS driver_name
        FROM driver_payouts p
        JOIN users u ON p.driver_id = u.id
        ORDER BY p.created_at DESC
        LIMIT 100
      `)
      .all() as unknown as PayoutRow[];
    return rows.map(mapPayout);
  }

  updatePayoutStatus(
    payoutId: string,
    status: DriverPayout['status']
  ): DriverPayout | null {
    const existing = this.db
      .prepare('SELECT id FROM driver_payouts WHERE id = ?')
      .get(payoutId);
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE driver_payouts SET status = ?, processed_at = ? WHERE id = ?')
      .run(status, now, payoutId);

    const row = this.db
      .prepare(`
        SELECT p.*, u.name AS driver_name
        FROM driver_payouts p
        JOIN users u ON p.driver_id = u.id
        WHERE p.id = ?
      `)
      .get(payoutId) as unknown as PayoutRow;
    const payout = mapPayout(row);
    this.events.emit('payout:updated', { payout });
    return payout;
  }
}
