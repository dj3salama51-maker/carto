import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../core/auth.js';
import type { PromosService } from './promos.service.js';

const validateSchema = z.object({
  code: z.string().min(1),
  subtotal: z.number().min(0),
  deliveryFee: z.number().min(0).default(15),
});

const createPromoSchema = z.object({
  code: z.string().min(2).max(24),
  descriptionAr: z.string().min(2).max(160),
  descriptionEn: z.string().min(2).max(160),
  discountType: z.enum(['percent', 'fixed', 'free_delivery']),
  value: z.number().min(1).max(1000),
  minOrder: z.number().min(0).default(0),
  maxDiscount: z.number().min(1).nullable().default(null),
});

export function createPromosRouter(promosService: PromosService): Router {
  const router = Router();

  router.get('/promos', (req, res) => {
    const includeInactive = req.query.all === 'true';
    const promos = promosService.listPromos(!includeInactive);
    res.json({ promos });
  });

  router.post('/promos/validate', requireAuth, (req, res) => {
    const parsed = validateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid promo validation payload' });
      return;
    }

    const result = promosService.validatePromo(
      parsed.data.code,
      parsed.data.subtotal,
      parsed.data.deliveryFee
    );
    res.json(result);
  });

  router.post(
    '/admin/promos',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = createPromoSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid promo payload' });
        return;
      }
      const promo = promosService.createPromo(parsed.data);
      res.status(201).json({ promo });
    }
  );

  return router;
}
