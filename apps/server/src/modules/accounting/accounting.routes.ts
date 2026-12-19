import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../../core/auth.js';
import type { PricingService } from '../pricing/pricing.service.js';
import type { AccountingService } from './accounting.service.js';

const adjustmentSchema = z.object({
  driverId: z.string().min(1),
  type: z.enum(['bonus', 'deduction']),
  amountEgp: z.number().positive().max(100000),
  descriptionAr: z.string().min(2).max(240),
  descriptionEn: z.string().max(240).optional(),
});

const settlementPreviewSchema = z.object({
  driverId: z.string().min(1),
  cycle: z.enum(['weekly', 'monthly', 'custom']).default('weekly'),
  periodStart: z.string().min(8),
  periodEnd: z.string().min(8),
  includeAllPrior: z.boolean().optional(),
});

const createSettlementSchema = settlementPreviewSchema.extend({
  method: z
    .enum(['instapay', 'vodafone_cash', 'bank', 'cash_handover'])
    .default('instapay'),
  referenceCode: z.string().max(100).optional(),
  notes: z.string().max(300).optional(),
});

export function createAccountingRouter(
  accountingService: AccountingService,
  pricingService: PricingService
): Router {
  const router = Router();

  router.get(
    '/admin/accounting/overview',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      res.json({
        rules: pricingService.getRules(),
        googleRouting: pricingService.getGoogleRoutingStatus(),
        driverSummaries: accountingService.getDriverAccountsSummary(),
        recentTransactions: accountingService.listTransactions({ limit: 150 }),
        settlements: accountingService.listSettlements({ limit: 100 }),
      });
    }
  );

  router.get(
    '/admin/accounting/transactions',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const driverId =
        typeof req.query.driverId === 'string' && req.query.driverId
          ? req.query.driverId
          : undefined;
      const status =
        req.query.status === 'unsettled' || req.query.status === 'settled'
          ? req.query.status
          : undefined;
      const limit = Number(req.query.limit);
      res.json({
        transactions: accountingService.listTransactions({
          driverId,
          status,
          limit: Number.isFinite(limit) ? limit : 200,
        }),
      });
    }
  );

  router.post(
    '/admin/accounting/adjustment',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = adjustmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid adjustment payload',
          details: parsed.error.flatten(),
        });
        return;
      }

      try {
        const transaction = accountingService.addAdjustment(parsed.data);
        res.status(201).json({ transaction });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.get(
    '/admin/accounting/settlements',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const driverId =
        typeof req.query.driverId === 'string' && req.query.driverId
          ? req.query.driverId
          : undefined;
      res.json({
        settlements: accountingService.listSettlements({ driverId, limit: 100 }),
      });
    }
  );

  router.post(
    '/admin/accounting/settlements/preview',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = settlementPreviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid settlement preview payload',
          details: parsed.error.flatten(),
        });
        return;
      }

      try {
        const preview = accountingService.previewSettlement(parsed.data);
        res.json({ preview });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.post(
    '/admin/accounting/settlements',
    requireAuth,
    requireRole('admin'),
    (req: AuthenticatedRequest, res) => {
      const parsed = createSettlementSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid settlement payload',
          details: parsed.error.flatten(),
        });
        return;
      }

      try {
        const result = accountingService.createSettlement({
          ...parsed.data,
          createdBy: req.auth!.userId,
        });
        res.status(201).json(result);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.get(
    '/drivers/me/ledger',
    requireAuth,
    requireRole('driver'),
    (req: AuthenticatedRequest, res) => {
      const summaries = accountingService.getDriverAccountsSummary();
      const summary =
        summaries.find((d) => d.driverId === req.auth!.userId) ?? null;
      const transactions = accountingService.listTransactions({
        driverId: req.auth!.userId,
        limit: 100,
      });
      const settlements = accountingService.listSettlements({
        driverId: req.auth!.userId,
        limit: 50,
      });
      res.json({
        summary,
        transactions,
        settlements,
        rules: pricingService.getRules(),
      });
    }
  );

  return router;
}
