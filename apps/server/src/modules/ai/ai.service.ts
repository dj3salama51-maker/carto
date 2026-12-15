import type { AIChatResponse, Coordinates, LanguageCode } from '@carto/shared';
import { config, type AIProviderName } from '../../core/config.js';
import type { CartoDb } from '../../core/db/database.js';
import {
  mapProductRow,
  mapStoreRow,
  type ProductRow,
  type StoreRow,
} from '../catalog/catalog.routes.js';
import type { PreferencesService } from '../preferences/preferences.service.js';
import type { AIProvider } from './ai.provider.js';
import { GeminiAIProvider } from './gemini.provider.js';
import { LocalSmartAIProvider } from './local.provider.js';
import { OpenAIProvider } from './openai.provider.js';

export class AIService {
  private readonly provider: AIProvider;

  constructor(
    private readonly db: CartoDb,
    private readonly preferencesService: PreferencesService
  ) {
    this.provider = this.resolveProvider(config.aiProvider);
  }

  private resolveProvider(name: AIProviderName): AIProvider {
    if (name === 'gemini') return new GeminiAIProvider();
    if (name === 'openai') return new OpenAIProvider();
    return new LocalSmartAIProvider();
  }

  getStatus() {
    return {
      activeProvider: this.provider.name,
      configuredMode: config.aiProvider,
      geminiConfigured: Boolean(config.geminiApiKey),
      openaiConfigured: Boolean(config.openaiApiKey),
      fallbackReady: true,
    };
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
    const storeRows = this.db
      .prepare('SELECT * FROM stores')
      .all() as unknown as StoreRow[];
    const stores = storeRows.map((s) => mapStoreRow(s, coords));

    const productRows = this.db
      .prepare('SELECT * FROM products WHERE is_available = 1')
      .all() as unknown as ProductRow[];
    const products = productRows.map((p) => mapProductRow(p, coords));

    const response = await this.provider.assistOrder({
      message: input.message,
      lang: input.lang ?? 'ar',
      coords,
      preferences,
      stores,
      products,
    });

    // Learn from AI query intent automatically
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
