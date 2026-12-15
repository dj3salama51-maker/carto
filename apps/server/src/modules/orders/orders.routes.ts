import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../../core/auth.js';
import type { OrdersService } from './orders.service.js';

const createOrderSchema = z.object({
  storeId: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().min(1).max(50),
      })
    )
    .min(1),
  deliveryAddress: z.string().min(2).max(240),
  deliveryLat: z.number().min(-90).max(90),
  deliveryLng: z.number().min(-180).max(180),
  deliveryDetails: z
    .object({
      building: z.string().max(40).optional(),
      floor: z.string().max(20).optional(),
      apartment: z.string().max(20).optional(),
      landmark: z.string().max(120).optional(),
    })
    .optional(),
  promoCode: z.string().max(24).optional(),
  paymentMethod: z.enum(['cash', 'card', 'wallet', 'instapay']).default('cash'),
  paymentReference: z.string().max(80).optional(),
  instapaySender: z.string().max(120).optional(),
  tipAmount: z.number().min(0).max(200).default(0),
  scheduledFor: z.string().max(60).optional(),
  notes: z.string().max(300).optional(),
  aiAssisted: z.boolean().optional(),
});

const respondSchema = z.object({
  accept: z.boolean(),
});

const statusSchema = z.object({
  status: z.enum([
    'pending',
    'assigned',
    'accepted',
    'preparing',
    'picked_up',
    'on_the_way',
    'delivered',
    'cancelled',
  ]),
});

const reassignSchema = z.object({
  driverId: z.string().min(1),
});

const messageSchema = z.object({
  text: z.string().min(1).max(500),
});

const reviewSchema = z.object({
  storeRating: z.number().int().min(1).max(5),
  driverRating: z.number().int().min(1).max(5),
  comment: z.string().max(300).optional(),
});

const instapayConfirmSchema = z.object({
  referenceCode: z.string().min(4).max(80),
  senderInfo: z.string().max(120).optional(),
});

const adminPaymentStatusSchema = z.object({
  paymentStatus: z.enum(['paid', 'unpaid', 'refunded']),
  adminNote: z.string().max(200).optional(),
});

export function createOrdersRouter(ordersService: OrdersService): Router {
  const router = Router();

  router.post(
    '/orders',
    requireAuth,
    requireRole('customer', 'admin'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid order payload', details: parsed.error.flatten() });
        return;
      }

      try {
        const order = await ordersService.createOrder(req.auth!.userId, parsed.data);
        res.status(201).json({ order });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.get('/orders', requireAuth, (req: AuthenticatedRequest, res) => {
    const limit = Number(req.query.limit);
    const offset = Number(req.query.offset);
    const orders = ordersService.listOrdersForActor({
      userId: req.auth!.userId,
      role: req.auth!.role,
      storeId: req.auth!.storeId ?? null,
      limit: Number.isFinite(limit) ? limit : 50,
      offset: Number.isFinite(offset) ? offset : 0,
    });
    res.json({ orders });
  });

  router.get('/orders/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const order = ordersService.getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const { userId, role, storeId } = req.auth!;
    if (
      role !== 'admin' &&
      order.customerId !== userId &&
      order.driverId !== userId &&
      !(role === 'merchant' && storeId === order.storeId)
    ) {
      res.status(403).json({ error: 'Access denied to this order' });
      return;
    }

    res.json({ order });
  });

  router.post(
    '/orders/:id/respond',
    requireAuth,
    requireRole('driver'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = respondSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid respond payload' });
        return;
      }

      try {
        const order = await ordersService.respondToAssignment(
          String(req.params.id),
          req.auth!.userId,
          parsed.data.accept
        );
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.patch(
    '/orders/:id/status',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const parsed = statusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid status payload' });
        return;
      }

      try {
        const order = ordersService.updateOrderStatus(
          String(req.params.id),
          {
            userId: req.auth!.userId,
            role: req.auth!.role,
            storeId: req.auth!.storeId ?? null,
          },
          parsed.data.status
        );
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.post(
    '/orders/:id/reassign',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = reassignSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'driverId is required' });
        return;
      }
      try {
        const order = ordersService.reassignDriver(
          String(req.params.id),
          parsed.data.driverId
        );
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.get(
    '/orders/:id/candidates',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      try {
        const candidates = ordersService.getOrderCandidates(String(req.params.id));
        res.json({ candidates });
      } catch (err) {
        res.status(404).json({ error: (err as Error).message });
      }
    }
  );

  router.get('/orders/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const order = ordersService.getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const { userId, role } = req.auth!;
    if (
      role !== 'admin' &&
      order.customerId !== userId &&
      order.driverId !== userId
    ) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    res.json({ messages: ordersService.listMessages(order.id) });
  });

  router.post('/orders/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = messageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message text is required' });
      return;
    }

    try {
      const message = ordersService.sendMessage(
        String(req.params.id),
        {
          userId: req.auth!.userId,
          role: req.auth!.role,
          name: req.auth!.name,
        },
        parsed.data.text
      );
      res.status(201).json({ message });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post(
    '/orders/:id/review',
    requireAuth,
    requireRole('customer'),
    (req: AuthenticatedRequest, res) => {
      const parsed = reviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid review payload' });
        return;
      }

      try {
        const order = ordersService.submitReview(
          String(req.params.id),
          req.auth!.userId,
          parsed.data
        );
        res.status(201).json({ order });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.post(
    '/orders/:id/instapay-confirm',
    requireAuth,
    requireRole('customer'),
    (req: AuthenticatedRequest, res) => {
      const parsed = instapayConfirmSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid InstaPay transfer reference code is required' });
        return;
      }
      try {
        const order = ordersService.submitOrderInstaPayReference(
          String(req.params.id),
          req.auth!.userId,
          parsed.data.referenceCode,
          parsed.data.senderInfo ?? ''
        );
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.patch(
    '/admin/orders/:id/payment-status',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = adminPaymentStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid paymentStatus payload' });
        return;
      }
      try {
        const order = ordersService.updateOrderPaymentStatus(
          String(req.params.id),
          parsed.data.paymentStatus,
          parsed.data.adminNote ?? ''
        );
        res.json({ order });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  return router;
}
