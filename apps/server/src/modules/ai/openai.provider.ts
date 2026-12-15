import type { AIChatResponse } from '@carto/shared';
import { config } from '../../core/config.js';
import type { AIContext, AIProvider } from './ai.provider.js';
import { LocalSmartAIProvider } from './local.provider.js';

export class OpenAIProvider implements AIProvider {
  readonly name = 'openai' as const;
  private readonly fallback = new LocalSmartAIProvider();

  async assistOrder(ctx: AIContext): Promise<AIChatResponse> {
    if (!config.openaiApiKey) {
      return this.fallback.assistOrder(ctx);
    }

    try {
      const localBaseline = await this.fallback.assistOrder(ctx);
      const compactCatalog = localBaseline.suggestedProducts.map((r) => ({
        productId: r.product.id,
        nameAr: r.product.nameAr,
        nameEn: r.product.nameEn,
        price: r.product.price,
        storeNameAr: r.store.nameAr,
        storeNameEn: r.store.nameEn,
        distanceKm: r.store.distanceKm,
      }));

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: config.openaiModel,
          temperature: 0.4,
          messages: [
            {
              role: 'system',
              content: `You are Carto AI, a concise ${ctx.lang === 'ar' ? 'Arabic' : 'English'} delivery shopping assistant. Reply in 2 short sentences using the provided catalog matches.`,
            },
            {
              role: 'user',
              content: `Query: "${ctx.message}"\nPreferences: ${ctx.preferences.preferredTags.join(', ')}\nMatches: ${JSON.stringify(compactCatalog)}`,
            },
          ],
        }),
      });

      if (!response.ok) {
        return localBaseline;
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();

      return {
        ...localBaseline,
        provider: 'openai',
        reply: text || localBaseline.reply,
      };
    } catch {
      return this.fallback.assistOrder(ctx);
    }
  }
}
