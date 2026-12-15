import type {
  AIChatResponse,
  AIRecommendation,
  QuickCartBundleItem,
  StoreCategory,
} from '@carto/shared';
import type { AIContext, AIProvider } from './ai.provider.js';

const CATEGORY_KEYWORDS: Array<{ category: StoreCategory; words: string[] }> = [
  {
    category: 'restaurant',
    words: [
      'مطعم',
      'أكل',
      'اكل',
      'غداء',
      'عشاء',
      'وجبة',
      'وجبات',
      'مشويات',
      'كفتة',
      'شاورما',
      'سلطة',
      'سلمون',
      'دجاج',
      'فراخ',
      'restaurant',
      'food',
      'meal',
      'dinner',
      'lunch',
      'eat',
      'grill',
      'salad',
      'chicken',
      'hungry',
      'جعان',
    ],
  },
  {
    category: 'supermarket',
    words: [
      'سوبرماركت',
      'مقاضي',
      'حليب',
      'لبن',
      'بيض',
      'فطار',
      'خبز',
      'عيش',
      'فواكه',
      'فاكهة',
      'عسل',
      'مياه',
      'مكسرات',
      'أورجانيك',
      'اورجانيك',
      'supermarket',
      'grocery',
      'groceries',
      'milk',
      'eggs',
      'breakfast',
      'bread',
      'fruit',
      'honey',
      'water',
      'nuts',
      'organic',
    ],
  },
  {
    category: 'pharmacy',
    words: [
      'صيدلية',
      'دواء',
      'ادوية',
      'مسكن',
      'صداع',
      'حرارة',
      'فيتامين',
      'إسعافات',
      'اسعافات',
      'واقي',
      'أوميجا',
      'اوميجا',
      'معقم',
      'جفاف',
      'تعبان',
      'pharmacy',
      'medicine',
      'pain',
      'headache',
      'fever',
      'vitamin',
      'first aid',
      'sunscreen',
      'sanitizer',
      'omega',
      'sick',
    ],
  },
  {
    category: 'general',
    words: [
      'قهوة',
      'لاتيه',
      'أمريكانو',
      'كافيه',
      'كيك',
      'تشيز',
      'حلويات',
      'شاحن',
      'كابل',
      'باور',
      'موبايل',
      'coffee',
      'latte',
      'americano',
      'cafe',
      'cake',
      'cheesecake',
      'dessert',
      'cable',
      'charger',
      'power bank',
      'usb',
    ],
  },
];

const TAG_KEYWORDS: Array<{ tag: string; words: string[] }> = [
  { tag: 'healthy', words: ['صحي', 'صحية', 'دايت', 'لايت', 'سلمون', 'سلطة', 'healthy', 'diet', 'light', 'salad', 'fitness', 'protein'] },
  { tag: 'spicy', words: ['حار', 'سبايسي', 'شطة', 'هالبينو', 'spicy', 'hot', 'jalapeno'] },
  { tag: 'fast', words: ['سريع', 'أسرع', 'اسرع', 'فوري', 'دلوقتي', 'عاجل', 'fast', 'quick', 'urgent', 'now', 'express'] },
  { tag: 'sweet', words: ['حلو', 'حلويات', 'كيك', 'عسل', 'تشيز', 'sweet', 'dessert', 'cake', 'honey'] },
  { tag: 'organic', words: ['أورجانيك', 'اورجانيك', 'طبيعي', 'عضوي', 'organic', 'natural'] },
  { tag: 'medicine', words: ['دواء', 'مسكن', 'فيتامين', 'صيدلية', 'طبي', 'medicine', 'pain', 'vitamin', 'pharmacy'] },
  { tag: 'daily', words: ['يومي', 'يومية', 'فطار', 'بيت', 'مقاضي', 'حليب', 'بيض', 'daily', 'breakfast', 'milk', 'eggs', 'water'] },
  { tag: 'grill', words: ['مشوي', 'مشويات', 'فحم', 'كفتة', 'شيش', 'grill', 'grilled', 'kofta', 'bbq'] },
  { tag: 'coffee', words: ['قهوة', 'لاتيه', 'إسبريسو', 'امريكانو', 'coffee', 'latte', 'espresso', 'americano'] },
  { tag: 'budget', words: ['رخيص', 'اقتصادي', 'توفير', 'أرخص', 'ارخص', 'budget', 'cheap', 'affordable'] },
  { tag: 'premium', words: ['فاخر', 'مميز', 'راقي', 'بريميوم', 'premium', 'luxury', 'special'] },
  { tag: 'family', words: ['عائلي', 'عائلة', 'كبير', 'أفراد', 'family', 'large', 'group'] },
];

export function extractIntentFromQuery(message: string) {
  const normalized = message.toLowerCase();

  const categories = new Set<StoreCategory>();
  for (const entry of CATEGORY_KEYWORDS) {
    if (entry.words.some((w) => normalized.includes(w))) {
      categories.add(entry.category);
    }
  }

  const tags = new Set<string>();
  for (const entry of TAG_KEYWORDS) {
    if (entry.words.some((w) => normalized.includes(w))) {
      tags.add(entry.tag);
    }
  }

  let maxPrice: number | null = null;
  const priceMatch = normalized.match(
    /(?:أقل من|اقل من|تحت|بحد أقصى|under|below|max|less than)\s*(\d+)/i
  );
  if (priceMatch && priceMatch[1]) {
    maxPrice = Number(priceMatch[1]);
  } else if (tags.has('budget')) {
    maxPrice = 150;
  }

  const prioritizeFastest =
    tags.has('fast') ||
    normalized.includes('أقرب') ||
    normalized.includes('اقرب') ||
    normalized.includes('nearest') ||
    normalized.includes('closest');

  return {
    categories: [...categories],
    tags: [...tags],
    maxPrice,
    prioritizeFastest,
  };
}

export class LocalSmartAIProvider implements AIProvider {
  readonly name = 'local' as const;

  async assistOrder(ctx: AIContext): Promise<AIChatResponse> {
    const intent = extractIntentFromQuery(ctx.message);
    const storeMap = new Map(ctx.stores.map((s) => [s.id, s]));
    const normalizedQuery = ctx.message.toLowerCase();
    const queryTokens = normalizedQuery
      .split(/[\s،,.;!?]+/)
      .filter((t) => t.length >= 2);

    const learnedTagSet = new Set(
      (ctx.preferences.learnedAffinities?.topTags ?? []).map((t) => t.key)
    );

    const scored: AIRecommendation[] = [];

    for (const product of ctx.products) {
      if (!product.isAvailable) continue;
      const store = storeMap.get(product.storeId);
      if (!store || !store.isOpen) continue;
      if (intent.maxPrice != null && product.price > intent.maxPrice) continue;

      let score = product.rating * 7;
      const reasonsAr: string[] = [];
      const reasonsEn: string[] = [];

      // Direct text overlap
      const haystack =
        `${product.nameAr} ${product.nameEn} ${product.descriptionAr} ${product.descriptionEn} ${store.nameAr} ${store.nameEn}`.toLowerCase();
      let textMatches = 0;
      for (const token of queryTokens) {
        if (haystack.includes(token)) {
          textMatches += 1;
        }
      }
      if (textMatches > 0) {
        score += textMatches * 16;
        reasonsAr.push('يطابق طلبك مباشرة');
        reasonsEn.push('Matches your request');
      }

      // Intent category match
      if (intent.categories.includes(product.category)) {
        score += 24;
      }

      // Intent tag match
      const matchedIntentTags = product.tags.filter((t) => intent.tags.includes(t));
      if (matchedIntentTags.length > 0) {
        score += matchedIntentTags.length * 16;
        reasonsAr.push(`يحتوي على (${matchedIntentTags.join('، ')})`);
        reasonsEn.push(`Tagged (${matchedIntentTags.join(', ')})`);
      }

      // Explicit user preferences match
      if (ctx.preferences.favoriteCategories.includes(product.category)) {
        score += 10;
      }
      const prefTagHits = product.tags.filter(
        (t) => ctx.preferences.preferredTags.includes(t) || learnedTagSet.has(t)
      );
      if (prefTagHits.length > 0) {
        score += prefTagHits.length * 8;
        reasonsAr.push('يناسب تفضيلاتك المحفوظة');
        reasonsEn.push('Fits your saved preferences');
      }

      // Proximity boost
      if (store.distanceKm != null) {
        const weight = intent.prioritizeFastest ? 6 : 3.5;
        score += Math.max(0, 16 - store.distanceKm * weight);
        if (store.distanceKm <= 1.8) {
          reasonsAr.push(`من متجر قريب (${store.distanceKm} كم)`);
          reasonsEn.push(`From nearby store (${store.distanceKm} km)`);
        }
      }

      const matchScore = Math.min(99, Math.max(58, Math.round(score)));
      scored.push({
        product,
        store,
        matchScore,
        reasonAr:
          reasonsAr.slice(0, 2).join(' • ') ||
          `خيار ممتاز من ${store.nameAr}`,
        reasonEn:
          reasonsEn.slice(0, 2).join(' • ') ||
          `Great option from ${store.nameEn}`,
      });
    }

    scored.sort((a, b) => b.matchScore - a.matchScore);
    const topRecommendations = scored.slice(0, 5);

    // Build a single-store smart quick-cart bundle from the top recommendation's store
    let quickCartBundle: AIChatResponse['quickCartBundle'] = null;
    if (topRecommendations.length > 0) {
      const leadStore = topRecommendations[0].store;
      const sameStoreItems = topRecommendations
        .filter((r) => r.store.id === leadStore.id)
        .slice(0, 2);

      const bundleItems: QuickCartBundleItem[] = sameStoreItems.map((r) => ({
        productId: r.product.id,
        storeId: leadStore.id,
        quantity: 1,
        nameAr: r.product.nameAr,
        nameEn: r.product.nameEn,
        price: r.product.price,
        imageEmoji: r.product.imageEmoji,
      }));

      const bundleTotal = bundleItems.reduce((sum, i) => sum + i.price * i.quantity, 0);

      quickCartBundle = {
        storeId: leadStore.id,
        storeNameAr: leadStore.nameAr,
        storeNameEn: leadStore.nameEn,
        items: bundleItems,
        bundleTotal,
      };
    }

    const reply = buildReply(ctx.lang, topRecommendations, intent, ctx.preferences.preferredTags);

    return {
      provider: 'local',
      reply,
      detectedIntent: intent,
      suggestedProducts: topRecommendations,
      quickCartBundle,
    };
  }
}

function buildReply(
  lang: 'ar' | 'en',
  recs: AIRecommendation[],
  intent: ReturnType<typeof extractIntentFromQuery>,
  preferredTags: string[]
): string {
  if (recs.length === 0) {
    return lang === 'ar'
      ? 'لم أجد منتجات تطابق كل الشروط الحالية (مثل الحد الأقصى للسعر). جرب توسيع البحث أو تعديل السعر.'
      : 'I could not find items matching all constraints (such as your max price). Try broadening your request.';
  }

  const top = recs[0];
  if (lang === 'ar') {
    const distPart =
      top.store.distanceKm != null
        ? `على بُعد ${top.store.distanceKm} كم (وصول متوقع خلال ${top.store.etaMinutes ?? 20} دقيقة)`
        : 'في منطقتك';
    const prefPart =
      preferredTags.length > 0
        ? ` مع مراعاة تفضيلاتك (${preferredTags.slice(0, 3).join('، ')})`
        : '';
    const budgetPart =
      intent.maxPrice != null ? ` وبسعر أقل من ${intent.maxPrice} ج.م` : '';
    return `رشّحت لك أفضل ${recs.length} خيارات${prefPart}${budgetPart}. أقرب وأفضل اختيار لك الآن هو "${top.product.nameAr}" من ${top.store.nameAr} ${distPart}. يمكنك إضافتها للسلة بنقرة واحدة!`;
  }

  const distPart =
    top.store.distanceKm != null
      ? `${top.store.distanceKm} km away (ETA ~${top.store.etaMinutes ?? 20} min)`
      : 'near you';
  const prefPart =
    preferredTags.length > 0
      ? ` tailored to your preferences (${preferredTags.slice(0, 3).join(', ')})`
      : '';
  return `Here are ${recs.length} smart picks${prefPart}. Top recommendation: "${top.product.nameEn}" from ${top.store.nameEn} (${distPart}). You can add the quick bundle to your cart in one tap!`;
}
