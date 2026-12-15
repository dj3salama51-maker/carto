import crypto from 'node:crypto';
import {
  roundTo,
  type DriverAccountSummary,
  type DriverLedgerTransaction,
  type DriverLedgerTxType,
  type DriverSettlement,
  type DriverSettlementPreview,
  type Order,
  type SettlementCycle,
  type SettlementDirection,
  type SettlementPaymentMethod,
} from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';
import type { EventBus } from '../../core/events.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { PricingService } from '../pricing/pricing.service.js';

interface LedgerRow {
  id: string;
  driver_id: string;
  driver_name?: string;
  order_id: string | null;
  settlement_id: string | null;
  type: DriverLedgerTxType;
  amount_egp: number;
  gross_delivery_fee_egp: number;
  platform_commission_egp: number;
  cash_collected_egp: number;
  distance_km: number;
  description_ar: string;
  description_en: string;
  status: 'unsettled' | 'settled';
  created_at: string;
}

interface SettlementRow {
  id: string;
  driver_id: string;
  driver_name?: string;
  cycle: SettlementCycle;
  period_start: string;
  period_end: string;
  order_count: number;
  total_road_km: number;
  gross_delivery_fees_egp: number;
  driver_earnings_egp: number;
  tips_total_egp: number;
  cash_collected_egp: number;
  platform_commission_egp: number;
  adjustments_net_egp: number;
  net_settlement_egp: number;
  direction: SettlementDirection;
  method: SettlementPaymentMethod;
  reference_code: string;
  notes: string;
  status: 'completed';
  created_by: string;
  created_at: string;
}

function mapLedgerRow(row: LedgerRow): DriverLedgerTransaction {
  return {
    id: row.id,
    driverId: row.driver_id,
    driverName: row.driver_name,
    orderId: row.order_id,
    settlementId: row.settlement_id,
    type: row.type,
    amountEgp: row.amount_egp,
    grossDeliveryFeeEgp: row.gross_delivery_fee_egp,
    platformCommissionEgp: row.platform_commission_egp,
    cashCollectedEgp: row.cash_collected_egp,
    distanceKm: row.distance_km,
    descriptionAr: row.description_ar,
    descriptionEn: row.description_en,
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapSettlementRow(row: SettlementRow): DriverSettlement {
  return {
    id: row.id,
    driverId: row.driver_id,
    driverName: row.driver_name ?? row.driver_id,
    cycle: row.cycle,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    orderCount: row.order_count,
    totalRoadKm: row.total_road_km,
    grossDeliveryFeesEgp: row.gross_delivery_fees_egp,
    driverEarningsEgp: row.driver_earnings_egp,
    tipsTotalEgp: row.tips_total_egp,
    cashCollectedEgp: row.cash_collected_egp,
    platformCommissionEgp: row.platform_commission_egp,
    adjustmentsNetEgp: row.adjustments_net_egp,
    netSettlementEgp: row.net_settlement_egp,
    direction: row.direction,
    method: row.method,
    referenceCode: row.reference_code,
    notes: row.notes,
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function resolveDirection(netBalance: number): SettlementDirection {
  if (netBalance > 0.01) return 'company_pays_driver';
  if (netBalance < -0.01) return 'driver_pays_company';
  return 'balanced';
}

function normalizeStartIso(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }
  return trimmed;
}

function normalizeEndIso(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:59.999Z`;
  }
  return trimmed;
}

/**
 * Maintains immutable driver ledger transactions, real-time balances,
 * COD cash tracking, and weekly/monthly settlements.
 */
export class AccountingService {
  constructor(
    private readonly db: CartoDb,
    private readonly pricingService: PricingService,
    private readonly events: EventBus,
    private readonly notificationsService?: NotificationsService
  ) {}

  /**
   * Computes exact driver payout and platform commission for a delivered order,
   * then records delivery_earning, tip_earning, and COD cash_collected entries idempotently.
   */
  recordOrderDelivered(order: Order): {
    driverPayoutEgp: number;
    platformCommissionEgp: number;
    tipEgp: number;
    driverTotalCredit: number;
  } {
    if (!order.driverId) {
      return {
        driverPayoutEgp: 0,
        platformCommissionEgp: 0,
        tipEgp: 0,
        driverTotalCredit: 0,
      };
    }

    const rules = this.pricingService.getRules();
    const shareRatio = Math.min(1, Math.max(0, rules.driverSharePct / 100));
    const driverPayoutEgp =
      order.pricingBreakdown?.driverPayoutEgp ??
      roundTo(order.deliveryFee * shareRatio + Math.max(0, rules.driverFixedBonusEgp), 2);
    const platformCommissionEgp =
      order.pricingBreakdown?.platformFeeEgp ??
      roundTo(Math.max(0, order.deliveryFee - order.deliveryFee * shareRatio), 2);
    const tipEgp = roundTo(Math.max(0, order.tipAmount ?? 0), 2);
    const distanceKm = roundTo(
      order.routeDistanceKm ?? order.pricingBreakdown?.routeDistanceKm ?? 0,
      2
    );

    const existing = this.db
      .prepare(
        "SELECT id FROM driver_ledger_transactions WHERE order_id = ? AND type = 'delivery_earning'"
      )
      .get(order.id);
    if (existing) {
      return {
        driverPayoutEgp,
        platformCommissionEgp,
        tipEgp,
        driverTotalCredit: roundTo(driverPayoutEgp + tipEgp, 2),
      };
    }

    const now = new Date().toISOString();
    const insertStmt = this.db.prepare(`
      INSERT INTO driver_ledger_transactions (
        id, driver_id, order_id, settlement_id, type,
        amount_egp, gross_delivery_fee_egp, platform_commission_egp,
        cash_collected_egp, distance_km, description_ar, description_en,
        status, created_at
      ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'unsettled', ?)
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      insertStmt.run(
        `DLTX-${crypto.randomUUID().slice(0, 10).toUpperCase()}`,
        order.driverId,
        order.id,
        'delivery_earning',
        driverPayoutEgp,
        order.deliveryFee,
        platformCommissionEgp,
        0,
        distanceKm,
        `أرباح توصيل طلب ${order.id} (${distanceKm} كم — حصة الكابتن ${rules.driverSharePct}%)`,
        `Delivery earning for order ${order.id} (${distanceKm} km — ${rules.driverSharePct}% share)`,
        now
      );

      if (tipEgp > 0) {
        insertStmt.run(
          `DLTX-${crypto.randomUUID().slice(0, 10).toUpperCase()}`,
          order.driverId,
          order.id,
          'tip_earning',
          tipEgp,
          0,
          0,
          0,
          0,
          `إكرامية عميل كاملة 100% للطلب ${order.id}`,
          `100% customer tip for order ${order.id}`,
          now
        );
      }

      if (order.paymentMethod === 'cash' && order.total > 0) {
        insertStmt.run(
          `DLTX-${crypto.randomUUID().slice(0, 10).toUpperCase()}`,
          order.driverId,
          order.id,
          'cash_collected',
          -roundTo(order.total, 2),
          0,
          0,
          roundTo(order.total, 2),
          0,
          `تحصيل كاش من العميل للطلب ${order.id} (${order.total} ج.م)`,
          `Cash collected from customer for order ${order.id} (${order.total} EGP)`,
          now
        );
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      driverPayoutEgp,
      platformCommissionEgp,
      tipEgp,
      driverTotalCredit: roundTo(driverPayoutEgp + tipEgp, 2),
    };
  }

  addAdjustment(input: {
    driverId: string;
    type: 'bonus' | 'deduction';
    amountEgp: number;
    descriptionAr: string;
    descriptionEn?: string;
  }): DriverLedgerTransaction {
    const driver = this.db
      .prepare('SELECT user_id FROM drivers WHERE user_id = ?')
      .get(input.driverId);
    if (!driver) {
      throw new Error('Driver not found');
    }

    const cleanAmt = roundTo(Math.abs(input.amountEgp), 2);
    if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) {
      throw new Error('Adjustment amount must be positive');
    }

    const signedAmount = input.type === 'bonus' ? cleanAmt : -cleanAmt;
    const id = `DLTX-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    const now = new Date().toISOString();

    this.db
      .prepare(`
        INSERT INTO driver_ledger_transactions (
          id, driver_id, order_id, settlement_id, type,
          amount_egp, gross_delivery_fee_egp, platform_commission_egp,
          cash_collected_egp, distance_km, description_ar, description_en,
          status, created_at
        ) VALUES (?, ?, NULL, NULL, ?, ?, 0, 0, 0, 0, ?, ?, 'unsettled', ?)
      `)
      .run(
        id,
        input.driverId,
        input.type,
        signedAmount,
        input.descriptionAr.trim(),
        (input.descriptionEn ?? input.descriptionAr).trim(),
        now
      );

    const row = this.db
      .prepare(`
        SELECT t.*, u.name AS driver_name
        FROM driver_ledger_transactions t
        JOIN users u ON t.driver_id = u.id
        WHERE t.id = ?
      `)
      .get(id) as unknown as LedgerRow;

    const tx = mapLedgerRow(row);
    this.events.emit('accounting:updated', { driverId: input.driverId });
    return tx;
  }

  getDriverAccountsSummary(): DriverAccountSummary[] {
    const drivers = this.db
      .prepare(`
        SELECT d.user_id, d.vehicle_type, d.is_online, d.completed_trips, d.total_earnings,
               u.name, u.phone
        FROM drivers d
        JOIN users u ON d.user_id = u.id
        ORDER BY d.completed_trips DESC, u.name ASC
      `)
      .all() as unknown as Array<{
      user_id: string;
      vehicle_type: DriverAccountSummary['vehicleType'];
      is_online: number;
      completed_trips: number;
      total_earnings: number;
      name: string;
      phone: string;
    }>;

    const allTx = this.db
      .prepare('SELECT * FROM driver_ledger_transactions')
      .all() as unknown as LedgerRow[];

    const settlementAggRows = this.db
      .prepare(`
        SELECT driver_id,
               COUNT(*) AS count,
               COALESCE(SUM(ABS(net_settlement_egp)), 0) AS settled_volume,
               MAX(created_at) AS last_at
        FROM driver_settlements
        GROUP BY driver_id
      `)
      .all() as unknown as Array<{
      driver_id: string;
      count: number;
      settled_volume: number;
      last_at: string | null;
    }>;

    const settlementByDriver = new Map(
      settlementAggRows.map((r) => [r.driver_id, r])
    );

    const txByDriver = new Map<string, LedgerRow[]>();
    for (const row of allTx) {
      const list = txByDriver.get(row.driver_id) ?? [];
      list.push(row);
      txByDriver.set(row.driver_id, list);
    }

    return drivers.map((drv) => {
      const rows = txByDriver.get(drv.user_id) ?? [];
      let totalRoadKm = 0;
      let unsettledTxCount = 0;
      let unsettledOrderCount = 0;
      let unsettledEarningsEgp = 0;
      let unsettledTipsEgp = 0;
      let unsettledAdjustmentsEgp = 0;
      let unsettledCashCollectedEgp = 0;
      let unsettledPlatformFeeEgp = 0;
      let netBalanceEgp = 0;
      let lifetimeLedgerEarnings = 0;

      for (const tx of rows) {
        if (tx.type === 'delivery_earning') {
          totalRoadKm += tx.distance_km;
          lifetimeLedgerEarnings += tx.amount_egp;
        } else if (tx.type === 'tip_earning' || tx.type === 'bonus') {
          lifetimeLedgerEarnings += tx.amount_egp;
        }

        if (tx.status === 'unsettled') {
          unsettledTxCount++;
          netBalanceEgp += tx.amount_egp;
          if (tx.type === 'delivery_earning') {
            unsettledOrderCount++;
            unsettledEarningsEgp += tx.amount_egp;
            unsettledPlatformFeeEgp += tx.platform_commission_egp;
          } else if (tx.type === 'tip_earning') {
            unsettledTipsEgp += tx.amount_egp;
          } else if (tx.type === 'bonus' || tx.type === 'deduction') {
            unsettledAdjustmentsEgp += tx.amount_egp;
          } else if (tx.type === 'cash_collected') {
            unsettledCashCollectedEgp += tx.cash_collected_egp;
          }
        }
      }

      const settledMeta = settlementByDriver.get(drv.user_id);
      const roundedNet = roundTo(netBalanceEgp, 2);

      return {
        driverId: drv.user_id,
        driverName: drv.name,
        phone: drv.phone,
        vehicleType: drv.vehicle_type,
        isOnline: drv.is_online === 1,
        completedTrips: drv.completed_trips,
        totalRoadKm: roundTo(totalRoadKm, 2),
        unsettledTxCount,
        unsettledOrderCount,
        unsettledEarningsEgp: roundTo(unsettledEarningsEgp, 2),
        unsettledTipsEgp: roundTo(unsettledTipsEgp, 2),
        unsettledAdjustmentsEgp: roundTo(unsettledAdjustmentsEgp, 2),
        unsettledCashCollectedEgp: roundTo(unsettledCashCollectedEgp, 2),
        unsettledPlatformFeeEgp: roundTo(unsettledPlatformFeeEgp, 2),
        netBalanceEgp: roundedNet,
        direction: resolveDirection(roundedNet),
        lifetimeEarningsEgp: roundTo(
          Math.max(drv.total_earnings, lifetimeLedgerEarnings),
          2
        ),
        lifetimeSettledEgp: roundTo(settledMeta?.settled_volume ?? 0, 2),
        lastSettlementAt: settledMeta?.last_at ?? null,
      };
    });
  }

  listTransactions(filters?: {
    driverId?: string;
    status?: 'unsettled' | 'settled';
    type?: DriverLedgerTxType;
    limit?: number;
  }): DriverLedgerTransaction[] {
    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (filters?.driverId) {
      conditions.push('t.driver_id = ?');
      params.push(filters.driverId);
    }
    if (filters?.status) {
      conditions.push('t.status = ?');
      params.push(filters.status);
    }
    if (filters?.type) {
      conditions.push('t.type = ?');
      params.push(filters.type);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.min(500, Math.max(1, Math.round(filters?.limit ?? 150)));

    const rows = this.db
      .prepare(`
        SELECT t.*, u.name AS driver_name
        FROM driver_ledger_transactions t
        JOIN users u ON t.driver_id = u.id
        ${whereSql}
        ORDER BY t.created_at DESC
        LIMIT ?
      `)
      .all(...params, limit) as unknown as LedgerRow[];

    return rows.map(mapLedgerRow);
  }

  previewSettlement(input: {
    driverId: string;
    cycle: SettlementCycle;
    periodStart: string;
    periodEnd: string;
    includeAllPrior?: boolean;
  }): DriverSettlementPreview {
    const driverUser = this.db
      .prepare('SELECT id, name FROM users WHERE id = ?')
      .get(input.driverId) as { id: string; name: string } | undefined;
    if (!driverUser) {
      throw new Error('Driver not found');
    }

    const startIso = normalizeStartIso(input.periodStart);
    const endIso = normalizeEndIso(input.periodEnd);

    const rows = (
      input.includeAllPrior
        ? this.db
            .prepare(`
              SELECT * FROM driver_ledger_transactions
              WHERE driver_id = ? AND status = 'unsettled' AND created_at <= ?
              ORDER BY created_at ASC
            `)
            .all(input.driverId, endIso)
        : this.db
            .prepare(`
              SELECT * FROM driver_ledger_transactions
              WHERE driver_id = ? AND status = 'unsettled'
                AND created_at >= ? AND created_at <= ?
              ORDER BY created_at ASC
            `)
            .all(input.driverId, startIso, endIso)
    ) as unknown as LedgerRow[];

    let orderCount = 0;
    let totalRoadKm = 0;
    let grossDeliveryFeesEgp = 0;
    let driverEarningsEgp = 0;
    let tipsTotalEgp = 0;
    let cashCollectedEgp = 0;
    let platformCommissionEgp = 0;
    let adjustmentsNetEgp = 0;
    let netSettlementEgp = 0;

    for (const tx of rows) {
      netSettlementEgp += tx.amount_egp;
      if (tx.type === 'delivery_earning') {
        orderCount++;
        totalRoadKm += tx.distance_km;
        grossDeliveryFeesEgp += tx.gross_delivery_fee_egp;
        driverEarningsEgp += tx.amount_egp;
        platformCommissionEgp += tx.platform_commission_egp;
      } else if (tx.type === 'tip_earning') {
        tipsTotalEgp += tx.amount_egp;
      } else if (tx.type === 'cash_collected') {
        cashCollectedEgp += tx.cash_collected_egp;
      } else if (tx.type === 'bonus' || tx.type === 'deduction') {
        adjustmentsNetEgp += tx.amount_egp;
      }
    }

    const roundedNet = roundTo(netSettlementEgp, 2);

    return {
      driverId: driverUser.id,
      driverName: driverUser.name,
      cycle: input.cycle,
      periodStart: startIso,
      periodEnd: endIso,
      transactionIds: rows.map((r) => r.id),
      orderCount,
      totalRoadKm: roundTo(totalRoadKm, 2),
      grossDeliveryFeesEgp: roundTo(grossDeliveryFeesEgp, 2),
      driverEarningsEgp: roundTo(driverEarningsEgp, 2),
      tipsTotalEgp: roundTo(tipsTotalEgp, 2),
      cashCollectedEgp: roundTo(cashCollectedEgp, 2),
      platformCommissionEgp: roundTo(platformCommissionEgp, 2),
      adjustmentsNetEgp: roundTo(adjustmentsNetEgp, 2),
      netSettlementEgp: roundedNet,
      direction: resolveDirection(roundedNet),
    };
  }

  createSettlement(input: {
    driverId: string;
    cycle: SettlementCycle;
    periodStart: string;
    periodEnd: string;
    includeAllPrior?: boolean;
    method: SettlementPaymentMethod;
    referenceCode?: string;
    notes?: string;
    createdBy: string;
  }): { settlement: DriverSettlement; settledTransactionCount: number } {
    const settlementId = `STL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();

    let preview: DriverSettlementPreview;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      preview = this.previewSettlement({
        driverId: input.driverId,
        cycle: input.cycle,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        includeAllPrior: input.includeAllPrior,
      });

      if (preview.transactionIds.length === 0) {
        throw new Error('No unsettled transactions found for this driver in the selected period');
      }

      this.db
        .prepare(`
          INSERT INTO driver_settlements (
            id, driver_id, cycle, period_start, period_end,
            order_count, total_road_km, gross_delivery_fees_egp,
            driver_earnings_egp, tips_total_egp, cash_collected_egp,
            platform_commission_egp, adjustments_net_egp, net_settlement_egp,
            direction, method, reference_code, notes, status, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
        `)
        .run(
          settlementId,
          input.driverId,
          input.cycle,
          preview.periodStart,
          preview.periodEnd,
          preview.orderCount,
          preview.totalRoadKm,
          preview.grossDeliveryFeesEgp,
          preview.driverEarningsEgp,
          preview.tipsTotalEgp,
          preview.cashCollectedEgp,
          preview.platformCommissionEgp,
          preview.adjustmentsNetEgp,
          preview.netSettlementEgp,
          preview.direction,
          input.method,
          input.referenceCode?.trim() ?? '',
          input.notes?.trim() ?? '',
          input.createdBy,
          now
        );

      const placeholders = preview.transactionIds.map(() => '?').join(',');
      this.db
        .prepare(`
          UPDATE driver_ledger_transactions
          SET status = 'settled', settlement_id = ?
          WHERE id IN (${placeholders})
        `)
        .run(settlementId, ...preview.transactionIds);

      const cycleAr =
        input.cycle === 'weekly'
          ? 'تسوية أسبوعية'
          : input.cycle === 'monthly'
          ? 'تسوية شهرية'
          : 'تسوية مخصصة';
      const cycleEn =
        input.cycle === 'weekly'
          ? 'Weekly settlement'
          : input.cycle === 'monthly'
          ? 'Monthly settlement'
          : 'Custom settlement';

      this.db
        .prepare(`
          INSERT INTO driver_ledger_transactions (
            id, driver_id, order_id, settlement_id, type,
            amount_egp, gross_delivery_fee_egp, platform_commission_egp,
            cash_collected_egp, distance_km, description_ar, description_en,
            status, created_at
          ) VALUES (?, ?, NULL, ?, 'settlement_payout', ?, 0, 0, 0, 0, ?, ?, 'settled', ?)
        `)
        .run(
          `DLTX-${crypto.randomUUID().slice(0, 10).toUpperCase()}`,
          input.driverId,
          settlementId,
          roundTo(-preview.netSettlementEgp, 2),
          `${cycleAr} (${settlementId}) — ${input.method}${input.referenceCode ? ` • ${input.referenceCode.trim()}` : ''}`,
          `${cycleEn} (${settlementId}) — ${input.method}${input.referenceCode ? ` • ${input.referenceCode.trim()}` : ''}`,
          now
        );

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const row = this.db
      .prepare(`
        SELECT s.*, u.name AS driver_name
        FROM driver_settlements s
        JOIN users u ON s.driver_id = u.id
        WHERE s.id = ?
      `)
      .get(settlementId) as unknown as SettlementRow;

    const settlement = mapSettlementRow(row);

    const absAmt = Math.abs(settlement.netSettlementEgp);
    const dirAr =
      settlement.direction === 'company_pays_driver'
        ? `تم تحويل مستحقاتك (${absAmt} ج.م)`
        : settlement.direction === 'driver_pays_company'
        ? `تم تأكيد توريد مبلغ (${absAmt} ج.م) للشركة`
        : 'تمت التسوية برصيد متعادل (0 ج.م)';
    const dirEn =
      settlement.direction === 'company_pays_driver'
        ? `Payout of ${absAmt} EGP settled to you`
        : settlement.direction === 'driver_pays_company'
        ? `Cash remittance of ${absAmt} EGP settled`
        : 'Account settled with 0 EGP balance';

    this.notificationsService?.notify(input.driverId, {
      titleAr: `تسوية حساب الكابتن (${settlement.id}) ✅`,
      titleEn: `Driver Settlement (${settlement.id}) ✅`,
      bodyAr: `${dirAr} عبر ${settlement.method}`,
      bodyEn: `${dirEn} via ${settlement.method}`,
      kind: 'payout',
    });

    this.events.emit('accounting:updated', { driverId: input.driverId, settlement });

    return {
      settlement,
      settledTransactionCount: preview.transactionIds.length,
    };
  }

  listSettlements(filters?: {
    driverId?: string;
    cycle?: SettlementCycle;
    limit?: number;
  }): DriverSettlement[] {
    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (filters?.driverId) {
      conditions.push('s.driver_id = ?');
      params.push(filters.driverId);
    }
    if (filters?.cycle) {
      conditions.push('s.cycle = ?');
      params.push(filters.cycle);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.min(200, Math.max(1, Math.round(filters?.limit ?? 100)));

    const rows = this.db
      .prepare(`
        SELECT s.*, u.name AS driver_name
        FROM driver_settlements s
        JOIN users u ON s.driver_id = u.id
        ${whereSql}
        ORDER BY s.created_at DESC
        LIMIT ?
      `)
      .all(...params, limit) as unknown as SettlementRow[];

    return rows.map(mapSettlementRow);
  }
}
