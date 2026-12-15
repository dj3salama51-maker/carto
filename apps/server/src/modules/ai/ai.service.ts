import type { AIChatResponse, AIProviderType, Coordinates, LanguageCode } from '@carto/shared';
import { config } from '../../core/config.js';
import type { CartoDb } from '../../core/db/database.js';
import {
  mapProductRow,
  mapStoreRow,
  type ProductRow,
  type StoreRow,
} from '../catalog/catalog.routes.js';
import type { PreferencesService } from '../preferences/preferences.service.js';
import { AIProviderError, type AIContext, type AIProvider } from './ai.provider.js';
import { AIKeyPoolService } from './aiKeyPool.service.js';
import { GeminiAIProvider } from './gemini.provider.js';
import { GroqAIProvider } from './groq.provider.js';
import { LocalSmartAIProvider } from './local.provider.js';
import { OpenAIProvider } from './openai.provider.js';

export class AIService {
  readonly keyPool: AIKeyPoolService;
  private readonly localProvider = new LocalSmartAIProvider();
  private readonly providers: Record<AIProviderType, AIProvider>;

  constructor(
    private readonly db: CartoDb,
    private readonly preferencesService: PreferencesService
  ) {
    this.keyPool = new AIKeyPoolService(db);
    this.providers = {
      gemini: new GeminiAIProvider(),
      groq: new GroqAIProvider(),
      openai: new OpenAIProvider(),
    };
  }

  getStatus() {
    const poolKeys = this.keyPool.listKeys();
    const activePoolKeys = poolKeys.filter((k) => k.isActive);
    const hasGemini =
      activePoolKeys.some((k) => k.provider === 'gemini') || Boolean(config.geminiApiKey);
    const hasGroq =
      activePoolKeys.some((k) => k.provider === 'groq') || Boolean(config.groqApiKey);
    const hasOpenai =
      activePoolKeys.some((k) => k.provider === 'openai') || Boolean(config.openaiApiKey);

    let activeProvider: 'local' | AIProviderType = 'local';
    if (activePoolKeys.length > 0) {
      activeProvider = activePoolKeys[0].provider;
    } else if (config.aiProvider !== 'local') {
      activeProvider = config.aiProvider;
    }

    return {
      activeProvider,
      configuredMode: config.aiProvider,
      geminiConfigured: hasGemini,
      groqConfigured: hasGroq,
      openaiConfigured: hasOpenai,
      activeAiKeys: activePoolKeys.length,
      fallbackReady: true,
    };
  }

  async testKey(id: string): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const row = this.keyPool.getKeyByIdRaw(id);
    if (!row) {
      throw new Error('API key not found');
    }

    const started = Date.now();
    const provider = this.providers[row.provider];
    const dummyPrefs = this.preferencesService.getUserPreferences('user-admin-1');
    try {
      await provider.assistOrder({
        message: 'Ping test',
        lang: 'en',
        preferences: dummyPrefs,
        stores: [],
        products: [],
        runtimeCredentials: { apiKey: row.api_key, model: row.model },
      });
      this.keyPool.recordSuccess(row.id);
      return {
        ok: true,
        latencyMs: Date.now() - started,
        message: `${row.provider.toUpperCase()} (${row.model}) responded cleanly`,
      };
    } catch (err) {
      const msg = (err as Error).message;
      const isRate = err instanceof AIProviderError ? err.isRateLimit : false;
      this.keyPool.recordFailure(row.id, msg, isRate);
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: msg,
      };
    }
  }

  async chat(
    userId: string,
    input: { message: string; lat?: number; lng?: number; lang?: LanguageCode }
  ): Promise<AIChatResponse> {
    const coords: Coordinates | undefined =
      input.lat != null && input.lng != null
        ? { lat: input.lat, lng: input.lng }
        : undefined;

    const preferences = this.preferencesService.getUserPreferences(userId);

    // Strictly query ONLY currently open stores & available products, bounded to 200 items
    const storeRows = this.db
      .prepare('SELECT * FROM stores WHERE is_open = 1 ORDER BY rating DESC LIMIT 100')
      .all() as unknown as StoreRow[];
    const stores = storeRows.map((s) => mapStoreRow(s, coords));

    const productRows = this.db
      .prepare(`
        SELECT p.* FROM products p
        JOIN stores s ON p.store_id = s.id
        WHERE p.is_available = 1 AND s.is_open = 1
        ORDER BY p.popular DESC, p.rating DESC
        LIMIT 200
      `)
      .all() as unknown as ProductRow[];
    const products = productRows.map((p) => mapProductRow(p, coords));

    const baseCtx: AIContext = {
      message: input.message,
      lang: input.lang ?? 'ar',
      coords,
      preferences,
      stores,
      products,
    };

    let response: AIChatResponse | null = null;

    // 1. Load balance across healthy Admin-configured AI API keys (Gemini / Groq / OpenAI)
    const healthyKeys = this.keyPool.getOrderedHealthyKeys();
    for (const keyRow of healthyKeys) {
      const provider = this.providers[keyRow.provider];
      try {
        const res = await provider.assistOrder({
          ...baseCtx,
          runtimeCredentials: { apiKey: keyRow.api_key, model: keyRow.model },
        });
        this.keyPool.recordSuccess(keyRow.id);
        response = { ...res, usedKeyLabel: keyRow.label };
        break;
      } catch (err) {
        const isRate = err instanceof AIProviderError ? err.isRateLimit : false;
        this.keyPool.recordFailure(keyRow.id, (err as Error).message, isRate);
      }
    }

    // 2. Fallback to .env configured provider if pool had no success
    if (!response && config.aiProvider !== 'local') {
      try {
        response = await this.providers[config.aiProvider].assistOrder(baseCtx);
      } catch {
        response = null;
      }
    }

    // 3. Always guarantee seamless local smart AI fallback
    if (!response) {
      response = await this.localProvider.assistOrder(baseCtx);
    }

    if (
      response.detectedIntent.categories.length > 0 ||
      response.detectedIntent.tags.length > 0
    ) {
      this.preferencesService.recordSignal(userId, {
        signalType: 'ai_query',
        category: response.detectedIntent.categories[0] ?? null,
        tags: response.detectedIntent.tags,
        weight: 0.8,
      });
    }

    return response;
  }
}
