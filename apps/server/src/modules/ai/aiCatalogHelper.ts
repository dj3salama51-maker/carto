import type {
  AIChatResponse,
  AIRecommendation,
  QuickCartBundleItem,
} from '@carto/shared';
import type { AIContext } from './ai.provider.js';

export function buildGroundedAIPrompt(
  ctx: AIContext,
  baseline: AIChatResponse
): string {
  // Prioritize baseline matches + top popular available items (max 45 items for tight latency)
  const prioritized = new Map<string, (typeof ctx.products)[number]>();
  for (const r of baseline.suggestedProducts) {
    prioritized.set(r.product.id, r.product);
  }
  for (const p of ctx.products) {
    if (prioritized.size >= 45) break;
    if (!prioritized.has(p.id)) prioritized.set(p.id, p);
  }

  const storeMap = new Map(ctx.stores.map((s) => [s.id, s]));
  const catalog = Array.from(prioritized.values())
    .map((p) => {
      const st = storeMap.get(p.storeId);
      if (!st || !st.isOpen || !p.isAvailable) return null;
      return {
        productId: p.id,
        nameAr: p.nameAr,
        nameEn: p.nameEn,
        price: p.price,
        category: p.category,
        storeId: st.id,
        storeNameAr: st.nameAr,
        storeNameEn: st.nameEn,
        distanceKm: st.distanceKm ?? null,
      };
    })
    .filter(Boolean);

  return [
    `You are Carto AI Robot, a smart ordering assistant for Carto delivery platform.`,
    `Customer language: ${ctx.lang === 'ar' ? 'Arabic' : 'English'}.`,
    `Customer message: "${ctx.message}"`,
    `User preferences: categories=[${ctx.preferences.favoriteCategories.join(',')}], tags=[${ctx.preferences.preferredTags.join(',')}], notes="${ctx.preferences.dietaryNotes}"`,
    `STRICT RULES:`,
    `1. ONLY pick products from the AVAILABLE_CATALOG JSON below (never invent products or prices).`,
    `2. Pick 1-3 matching items from the SAME open store if building an order bundle.`,
    `3. If AVAILABLE_CATALOG is empty or nothing matches, explain politely in "reply" and return "items": [].`,
    `4. Respond with STRICT valid JSON only (no markdown): {"reply":"<short 1-2 sentence reply in customer language>","items":[{"productId":"...","quantity":1}]}`,
    `AVAILABLE_CATALOG=${JSON.stringify(catalog)}`,
  ].join('\n');
}

export function applyStructuredLLMOutput(
  rawText: string,
  provider: 'gemini' | 'groq' | 'openai',
  ctx: AIContext,
  baseline: AIChatResponse
): AIChatResponse {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  let parsed: {
    reply?: string;
    items?: Array<{ productId?: string; quantity?: number }>;
  } | null = null;

  try {
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsed = JSON.parse(jsonMatch[0]) as {
        reply?: string;
        items?: Array<{ productId?: string; quantity?: number }>;
      };
    }
  } catch {
    parsed = null;
  }

  if (!parsed) {
    return {
      ...baseline,
      provider,
      reply: cleaned || baseline.reply,
    };
  }

  const productMap = new Map(ctx.products.map((p) => [p.id, p]));
  const storeMap = new Map(ctx.stores.map((s) => [s.id, s]));

  const validRecs: AIRecommendation[] = [];
  const bundleItems: QuickCartBundleItem[] = [];
  let chosenStoreId: string | null = null;

  for (const item of parsed.items ?? []) {
    if (!item.productId) continue;
    const prod = productMap.get(item.productId);
    if (!prod || !prod.isAvailable) continue;
    const store = storeMap.get(prod.storeId);
    if (!store || !store.isOpen) continue;

    validRecs.push({
      product: prod,
      store,
      matchScore: 98,
      reasonAr: 'مختار بالذكاء الاصطناعي من المتاح الآن',
      reasonEn: 'AI-selected from live available items',
    });

    if (!chosenStoreId) chosenStoreId = store.id;
    if (store.id === chosenStoreId) {
      const qty = Math.max(1, Math.min(10, Math.round(item.quantity ?? 1)));
      bundleItems.push({
        productId: prod.id,
        storeId: store.id,
        quantity: qty,
        nameAr: prod.nameAr,
        nameEn: prod.nameEn,
        price: prod.price,
        imageEmoji: prod.imageEmoji,
      });
    }
  }

  if (validRecs.length === 0) {
    return {
      ...baseline,
      provider,
      reply: parsed.reply?.trim() || baseline.reply,
    };
  }

  const chosenStore = chosenStoreId ? storeMap.get(chosenStoreId) : null;
  const bundleTotal =
    Math.round(bundleItems.reduce((s, i) => s + i.price * i.quantity, 0) * 100) / 100;

  return {
    provider,
    reply: parsed.reply?.trim() || baseline.reply,
    detectedIntent: baseline.detectedIntent,
    suggestedProducts: validRecs,
    quickCartBundle:
      bundleItems.length > 0 && chosenStore
        ? {
            storeId: chosenStore.id,
            storeNameAr: chosenStore.nameAr,
            storeNameEn: chosenStore.nameEn,
            items: bundleItems,
            bundleTotal,
          }
        : baseline.quickCartBundle,
  };
}
