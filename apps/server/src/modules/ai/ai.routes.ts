import { Router } from 'express';
import { z } from 'zod';
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../../core/auth.js';
import type { AIService } from './ai.service.js';

const chatSchema = z.object({
  message: z.string().min(1).max(500),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  lang: z.enum(['ar', 'en']).default('ar'),
  preferredKeyId: z.string().max(64).optional(),
});

const discoverModelsSchema = z.object({
  provider: z.enum(['gemini', 'groq', 'openai']),
  apiKey: z.string().max(300).optional(),
  keyId: z.string().max(64).optional(),
});

const createKeySchema = z.object({
  label: z.string().min(2).max(60),
  provider: z.enum(['gemini', 'groq', 'openai']),
  apiKey: z.string().min(8).max(300),
  model: z.string().max(80).optional(),
  priority: z.number().int().min(1).max(100).default(1),
  isActive: z.boolean().default(true),
});

const patchKeySchema = z.object({
  label: z.string().min(2).max(60).optional(),
  model: z.string().max(80).optional(),
  isActive: z.boolean().optional(),
  priority: z.number().int().min(1).max(100).optional(),
  clearCooldown: z.boolean().optional(),
});

export function createAIRouter(aiService: AIService): Router {
  const router = Router();

  router.get('/ai/status', (_req, res) => {
    res.json(aiService.getStatus());
  });

  router.get('/ai/models', (_req, res) => {
    res.json({ models: aiService.listAvailableModels() });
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

  router.get(
    '/admin/ai-keys',
    requireAuth,
    requireRole('admin'),
    (_req, res) => {
      res.json({ keys: aiService.keyPool.listKeys(), status: aiService.getStatus() });
    }
  );

  router.post(
    '/admin/ai-keys',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = createKeySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid AI API key payload' });
        return;
      }
      const key = aiService.keyPool.addKey(parsed.data);
      res.status(201).json({ key });
    }
  );

  router.patch(
    '/admin/ai-keys/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = patchKeySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid key update payload' });
        return;
      }
      const key = aiService.keyPool.updateKey(String(req.params.id), parsed.data);
      if (!key) {
        res.status(404).json({ error: 'AI key not found' });
        return;
      }
      res.json({ key });
    }
  );

  router.delete(
    '/admin/ai-keys/:id',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const ok = aiService.keyPool.deleteKey(String(req.params.id));
      if (!ok) {
        res.status(404).json({ error: 'AI key not found' });
        return;
      }
      res.json({ ok: true, id: String(req.params.id) });
    }
  );

  router.post(
    '/admin/ai-keys/discover-models',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      const parsed = discoverModelsSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid model discovery payload' });
        return;
      }
      try {
        const models = await aiService.discoverProviderModels(parsed.data);
        res.json({ models });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }
  );

  router.post(
    '/admin/ai-keys/:id/test',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      try {
        const result = await aiService.testKey(String(req.params.id));
        res.json(result);
      } catch (err) {
        res.status(404).json({ error: (err as Error).message });
      }
    }
  );

  return router;
}
