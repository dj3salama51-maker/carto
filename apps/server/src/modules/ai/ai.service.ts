import type {
  AIChatResponse,
  AIProviderType,
  AvailableAIModelOption,
  Coordinates,
  LanguageCode,
} from '@carto/shared';
import { config } from '../../core/config.js';
import type { CartoDb } from '../../core/db/database.js';
import {
  mapProductRow,
  mapStoreRow,
  type ProductRow,
  type StoreRow,
} from '../catalog/catalog.routes.js';
import type { PreferencesService } from '../preferences/preferences.service.js';
import {
  AIProviderError,
  extractUpstreamAIError,
  type AIContext,
  type AIProvider,
} from './ai.provider.js';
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

  listAvailableModels(): AvailableAIModelOption[] {
    const options: AvailableAIModelOption[] = [
      {
        id: 'auto',
        label: 'Auto Smart Load Balancer',
        provider: 'auto',
        model: 'auto',
      },
    ];

    const poolKeys = this.keyPool.listKeys().filter((k) => k.isActive);
    for (const k of poolKeys) {
      const inCooldown = Boolean(
        k.cooldownUntil && new Date(k.cooldownUntil).getTime() > Date.now()
      );
      options.push({
        id: k.id,
        label: k.label,
        provider: k.provider,
        model: k.model,
        inCooldown,
      });
    }

    if (poolKeys.length === 0 && config.aiProvider !== 'local') {
      const envModel =
        config.aiProvider === 'gemini'
          ? config.geminiModel
          : config.aiProvider === 'groq'
          ? config.groqModel
          : config.openaiModel;
      options.push({
        id: 'env-default',
        label: `${config.aiProvider.toUpperCase()} Default`,
        provider: config.aiProvider,
        model: envModel,
      });
    }

    options.push({
      id: 'local',
      label: 'Carto Local Smart AI',
      provider: 'local',
      model: 'carto-local-v4',
    });

    return options;
  }

  async discoverProviderModels(input: {
    provider: AIProviderType;
    apiKey?: string;
    keyId?: string;
  }): Promise<string[]> {
    let apiKey = (input.apiKey ?? '').trim();
    let provider = input.provider;
    if (!apiKey && input.keyId) {
      const row = this.keyPool.getKeyByIdRaw(input.keyId);
      if (!row) {
        throw new Error('Saved AI key not found');
      }
      apiKey = row.api_key.trim();
      provider = row.provider;
    }
    if (!apiKey) {
      throw new Error('API key is required to fetch available models');
    }

    if (provider === 'groq') {
      const res = await fetch('https://api.groq.com/openai/v1/models', {
        signal: AbortSignal.timeout(8_000),
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(extractUpstreamAIError('Groq', res.status, body));
      }
      const data = (await res.json()) as { data?: Array<{ id: string; active?: boolean }> };
      const models = (data.data ?? [])
        .filter(
          (m) =>
            m.active !== false &&
            !m.id.includes('whisper') &&
            !m.id.includes('guard') &&
            !m.id.includes('tts') &&
            !m.id.includes('safeguard')
        )
        .map((m) => m.id);
      return Array.from(new Set(models)).sort((a, b) => {
        const score = (id: string) =>
          id.includes('llama-3.3-70b')
            ? 0
            : id.includes('llama-3.1-8b')
            ? 1
            : id.includes('qwen')
            ? 2
            : 3;
        return score(a) - score(b) || a.localeCompare(b);
      });
    }

    if (provider === 'gemini') {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(8_000) }
      );
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(extractUpstreamAIError('Gemini', res.status, body));
      }
      const data = (await res.json()) as {
        models?: Array<{
          name: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      const models = (data.models ?? [])
        .filter(
          (m) =>
            m.supportedGenerationMethods?.includes('generateContent') &&
            !m.name.includes('embedding') &&
            !m.name.includes('gemini-1.') &&
            !m.name.includes('gemini-2.0')
        )
        .map((m) => m.name.replace(/^models\//, ''));
      return Array.from(new Set(models)).sort((a, b) => b.localeCompare(a));
    }

    // OpenAI
    const res = await fetch('https://api.openai.com/v1/models', {
      signal: AbortSignal.timeout(8_000),
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(extractUpstreamAIError('OpenAI', res.status, body));
    }
    const data = (await res.json()) as { data?: Array<{ id: string }> };
    const models = (data.data ?? [])
      .map((m) => m.id)
      .filter(
        (id) =>
          (id.startsWith('gpt-') || id.startsWith('o3') || id.startsWith('o4')) &&
          !id.includes('audio') &&
          !id.includes('realtime') &&
          !id.includes('transcribe') &&
          !id.includes('tts') &&
          !id.includes('image')
      );
    return Array.from(new Set(models)).sort((a, b) => b.localeCompare(a));
  }

  async chat(
    userId: string,
    input: {
      message: string;
      lat?: number;
      lng?: number;
      lang?: LanguageCode;
      preferredKeyId?: string;
    }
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
    const prefId = (input.preferredKeyId ?? 'auto').trim();

    if (prefId === 'local') {
      response = await this.localProvider.assistOrder(baseCtx);
    } else {
      // 1. Load balance across healthy Admin-configured AI API keys (Gemini / Groq / OpenAI)
      // If user explicitly picked a specific model/key ID, try that active key first
      const healthyKeys = this.keyPool.getOrderedHealthyKeys();
      const orderedKeys = [...healthyKeys];
      if (prefId && prefId !== 'auto' && prefId !== 'env-default') {
        const chosenRow = this.keyPool.getKeyByIdRaw(prefId);
        if (chosenRow && chosenRow.is_active === 1) {
          const withoutChosen = orderedKeys.filter((k) => k.id !== chosenRow.id);
          orderedKeys.splice(0, orderedKeys.length, chosenRow, ...withoutChosen);
        }
      }

      for (const keyRow of orderedKeys) {
        const provider = this.providers[keyRow.provider];
        try {
          const res = await provider.assistOrder({
            ...baseCtx,
            runtimeCredentials: { apiKey: keyRow.api_key, model: keyRow.model },
          });
          this.keyPool.recordSuccess(keyRow.id);
          response = { ...res, usedKeyLabel: `${keyRow.label} • ${keyRow.model}` };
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
