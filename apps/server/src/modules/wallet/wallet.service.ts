import crypto from 'node:crypto';
import type {
  DriverPayout,
  WalletSummary,
  WalletTransaction,
} from '@carto/shared';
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

  topUp(userId: string, amount: number): WalletSummary {
    if (!Number.isFinite(amount) || amount <= 0 || amount > 20000) {
      throw new Error('Top-up amount must be between 1 and 20,000 EGP');
    }
    this.ensureWallet(userId);
    const now = new Date().toISOString();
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
      descriptionAr: `شحن محفظة Carto بمبلغ ${amount} ج.م`,
      descriptionEn: `Carto Wallet top-up of ${amount} EGP`,
    });

    const summary = this.getWallet(userId);
    this.events.emit('wallet:updated', { wallet: summary });
    return summary;
  }

  debitForOrder(userId: string, amount: number, orderId: string): WalletSummary {
    this.ensureWallet(userId);
    const w = this.db
      .prepare('SELECT balance FROM wallets WHERE user_id = ?')
      .get(userId) as { balance: number };
    if (w.balance < amount) {
      throw new Error(
        `Insufficient wallet balance (${Math.round(w.balance * 100) / 100} EGP available)`
      );
    }

    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE wallets SET balance = balance - ?, updated_at = ? WHERE user_id = ?')
      .run(amount, now, userId);

    this.recordTx({
      userId,
      type: 'order_payment',
      amount: -amount,
      pointsDelta: 0,
      descriptionAr: `دفع قيمة الطلب ${orderId} من المحفظة`,
      descriptionEn: `Paid order ${orderId} via Carto Wallet`,
      orderId,
    });

    const summary = this.getWallet(userId);
    this.events.emit('wallet:updated', { wallet: summary });
    return summary;
  }

  refundForOrder(userId: string, amount: number, orderId: string): WalletSummary {
    this.ensureWallet(userId);
    const now = new Date().toISOString();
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
    const w = this.db
      .prepare('SELECT loyalty_points FROM wallets WHERE user_id = ?')
      .get(userId) as { loyalty_points: number };
    if (w.loyalty_points < points) {
      throw new Error('Not enough loyalty points to redeem');
    }

    const creditedEgp = (points / 100) * 25; // 100 points = 25 EGP
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE wallets
        SET loyalty_points = loyalty_points - ?, balance = balance + ?,
            lifetime_earned = lifetime_earned + ?, updated_at = ?
        WHERE user_id = ?
      `)
      .run(points, creditedEgp, creditedEgp, now, userId);

    this.recordTx({
      userId,
      type: 'loyalty_redeem',
      amount: creditedEgp,
      pointsDelta: -points,
      descriptionAr: `استبدال ${points} نقطة ولاء بمبلغ ${creditedEgp} ج.م`,
      descriptionEn: `Redeemed ${points} loyalty points for ${creditedEgp} EGP`,
    });

    const wallet = this.getWallet(userId);
    this.events.emit('wallet:updated', { wallet });
    return { wallet, creditedEgp };
  }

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
    const { availableForPayout } = this.getDriverAvailableBalance(driverId);
    if (amount > availableForPayout) {
      throw new Error(
        `Requested amount exceeds available balance (${availableForPayout} EGP)`
      );
    }

    const id = `pay-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO driver_payouts (id, driver_id, amount, status, method, note, created_at)
        VALUES (?, ?, ?, 'pending', ?, ?, ?)
      `)
      .run(id, driverId, amount, method, note.trim(), now);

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
