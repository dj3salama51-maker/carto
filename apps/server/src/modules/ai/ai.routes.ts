import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../../core/auth.js';
import type { AIService } from './ai.service.js';

const chatSchema = z.object({
  message: z.string().min(1).max(500),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  lang: z.enum(['ar', 'en']).default('ar'),
});

export function createAIRouter(aiService: AIService): Router {
  const router = Router();

  router.get('/ai/status', (_req, res) => {
    res.json(aiService.getStatus());
  });

  router.post('/ai/chat', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid AI chat request' });
      return;
    }

    try {
      const response = await aiService.chat(req.auth!.userId, parsed.data);
      res.json(response);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return router;
}
