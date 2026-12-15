import type { AIChatResponse } from '@carto/shared';
import { config } from '../../core/config.js';
import type { AIContext, AIProvider } from './ai.provider.js';
import { LocalSmartAIProvider } from './local.provider.js';

export class GeminiAIProvider implements AIProvider {
  readonly name = 'gemini' as const;
  private readonly fallback = new LocalSmartAIProvider();

  async assistOrder(ctx: AIContext): Promise<AIChatResponse> {
    if (!config.geminiApiKey) {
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

      const prompt = [
        `You are Carto AI, a helpful ${ctx.lang === 'ar' ? 'Arabic' : 'English'} ordering assistant.`,
        `User message: "${ctx.message}"`,
        `User preferences: categories=${ctx.preferences.favoriteCategories.join(',')}, tags=${ctx.preferences.preferredTags.join(',')}, notes="${ctx.preferences.dietaryNotes}"`,
        `Top matched catalog options: ${JSON.stringify(compactCatalog)}`,
        `Write a concise, friendly 2-sentence reply in ${ctx.lang === 'ar' ? 'Arabic' : 'English'} recommending the best item(s) and mentioning proximity/preferences. Return plain text only.`,
      ].join('\n');

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        config.geminiModel
      )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      });

      if (!response.ok) {
        return localBaseline;
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

      return {
        ...localBaseline,
        provider: 'gemini',
        reply: text || localBaseline.reply,
      };
    } catch {
      return this.fallback.assistOrder(ctx);
    }
  }
}
