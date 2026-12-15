import crypto from 'node:crypto';
import type {
  AIRecommendation,
  Coordinates,
  DeliveryPriority,
  PreferenceAffinityItem,
  PriceTier,
  StoreCategory,
  UserPreferences,
} from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';
import type { EventBus } from '../../core/events.js';
import {
  mapProductRow,
  mapStoreRow,
  type ProductRow,
  type StoreRow,
} from '../catalog/catalog.routes.js';

interface PrefRow {
  user_id: string;
  favorite_categories_json: string;
  preferred_tags_json: string;
  price_tier: PriceTier;
  delivery_priority: DeliveryPriority;
  dietary_notes: string;
  updated_at: string;
}

interface SignalRow {
  category: StoreCategory | null;
  tags_json: string;
  weight: number;
}

export class PreferencesService {
  constructor(
    private readonly db: CartoDb,
    private readonly events: EventBus
  ) {}

  getUserPreferences(userId: string): UserPreferences {
    let row = this.db
      .prepare('SELECT * FROM user_preferences WHERE user_id = ?')
      .get(userId) as PrefRow | undefined;

    if (!row) {
      const now = new Date().toISOString();
      this.db
        .prepare(`
          INSERT INTO user_preferences (
            user_id, favorite_categories_json, preferred_tags_json,
            price_tier, delivery_priority, dietary_notes, updated_at
          ) VALUES (?, '[]', '[]', 'balanced', 'balanced', '', ?)
        `)
        .run(userId, now);
      row = this.db
        .prepare('SELECT * FROM user_preferences WHERE user_id = ?')
        .get(userId) as unknown as PrefRow;
    }

    const signals = this.db
      .prepare('SELECT category, tags_json, weight FROM user_preference_signals WHERE user_id = ?')
      .all(userId) as unknown as SignalRow[];

    const categoryScores = new Map<string, number>();
    const tagScores = new Map<string, number>();

    for (const s of signals) {
      if (s.category) {
        categoryScores.set(s.category, (categoryScores.get(s.category) ?? 0) + s.weight);
      }
      const tags = JSON.parse(s.tags_json) as string[];
      for (const tag of tags) {
        tagScores.set(tag, (tagScores.get(tag) ?? 0) + s.weight);
      }
    }

    const sortAffinity = (map: Map<string, number>): PreferenceAffinityItem[] =>
      [...map.entries()]
        .map(([key, weight]) => ({ key, weight: Math.round(weight * 10) / 10 }))
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 6);

    return {
      userId: row.user_id,
      favoriteCategories: JSON.parse(row.favorite_categories_json) as StoreCategory[],
      preferredTags: JSON.parse(row.preferred_tags_json) as string[],
      priceTier: row.price_tier,
      deliveryPriority: row.delivery_priority,
      dietaryNotes: row.dietary_notes,
      updatedAt: row.updated_at,
      learnedAffinities: {
        topCategories: sortAffinity(categoryScores),
        topTags: sortAffinity(tagScores),
        signalCount: signals.length,
      },
    };
  }

  updateUserPreferences(
    userId: string,
    input: {
      favoriteCategories?: StoreCategory[];
      preferredTags?: string[];
      priceTier?: PriceTier;
      deliveryPriority?: DeliveryPriority;
      dietaryNotes?: string;
    }
  ): UserPreferences {
    const current = this.getUserPreferences(userId);
    const now = new Date().toISOString();

    const nextCategories = input.favoriteCategories ?? current.favoriteCategories;
    const nextTags = input.preferredTags ?? current.preferredTags;
    const nextTier = input.priceTier ?? current.priceTier;
    const nextPriority = input.deliveryPriority ?? current.deliveryPriority;
    const nextNotes = input.dietaryNotes ?? current.dietaryNotes;

    this.db
      .prepare(`
        UPDATE user_preferences
        SET favorite_categories_json = ?, preferred_tags_json = ?,
            price_tier = ?, delivery_priority = ?, dietary_notes = ?, updated_at = ?
        WHERE user_id = ?
      `)
      .run(
        JSON.stringify(nextCategories),
        JSON.stringify(nextTags),
        nextTier,
        nextPriority,
        nextNotes,
        now,
        userId
      );

    const updated = this.getUserPreferences(userId);
    this.events.emit('preferences:updated', { preferences: updated });
    return updated;
  }

  recordSignal(
    userId: string,
    input: {
      signalType: 'order' | 'ai_query' | 'like' | 'view';
      category?: StoreCategory | null;
      tags?: string[];
      storeId?: string | null;
      productId?: string | null;
      weight?: number;
    }
  ): void {
    const id = `sig-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO user_preference_signals (
          id, user_id, signal_type, category, tags_json, store_id, product_id, weight, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        userId,
        input.signalType,
        input.category ?? null,
        JSON.stringify(input.tags ?? []),
        input.storeId ?? null,
        input.productId ?? null,
        input.weight ?? 1,
        now
      );
  }

  getPersonalizedRecommendations(
    userId: string,
    coords?: Coordinates,
    limit = 8
  ): AIRecommendation[] {
    const prefs = this.getUserPreferences(userId);
    const learnedCatMap = new Map(
      (prefs.learnedAffinities?.topCategories ?? []).map((c) => [c.key, c.weight])
    );
    const learnedTagMap = new Map(
      (prefs.learnedAffinities?.topTags ?? []).map((t) => [t.key, t.weight])
    );

    const storeRows = this.db
      .prepare('SELECT * FROM stores WHERE is_open = 1')
      .all() as unknown as StoreRow[];
    const storeMap = new Map(storeRows.map((s) => [s.id, mapStoreRow(s, coords)]));

    const productRows = this.db
      .prepare('SELECT * FROM products WHERE is_available = 1')
      .all() as unknown as ProductRow[];

    const recommendations: AIRecommendation[] = [];

    for (const pRow of productRows) {
      const store = storeMap.get(pRow.store_id);
      if (!store) continue;
      const product = mapProductRow(pRow, coords);

      let score = product.rating * 8;
      const matchedReasonsAr: string[] = [];
      const matchedReasonsEn: string[] = [];

      if (prefs.favoriteCategories.includes(product.category)) {
        score += 22;
        matchedReasonsAr.push('من فئاتك المفضلة');
        matchedReasonsEn.push('Matches your favorite category');
      }

      const learnedCatWeight = learnedCatMap.get(product.category) ?? 0;
      if (learnedCatWeight > 0) {
        score += Math.min(18, learnedCatWeight * 3);
      }

      const matchedExplicitTags = product.tags.filter((t) =>
        prefs.preferredTags.includes(t)
      );
      if (matchedExplicitTags.length > 0) {
        score += matchedExplicitTags.length * 14;
        matchedReasonsAr.push(`يناسب تفضيلك (${matchedExplicitTags.join('، ')})`);
        matchedReasonsEn.push(`Matches your tags (${matchedExplicitTags.join(', ')})`);
      }

      let learnedTagBoost = 0;
      for (const tag of product.tags) {
        learnedTagBoost += learnedTagMap.get(tag) ?? 0;
      }
      if (learnedTagBoost > 0) {
        score += Math.min(18, learnedTagBoost * 2.5);
        if (matchedExplicitTags.length === 0) {
          matchedReasonsAr.push('بناءً على طلباتك وبحثك السابق');
          matchedReasonsEn.push('Based on your past orders & activity');
        }
      }

      if (prefs.priceTier === 'budget' && product.price <= 140) {
        score += 12;
        matchedReasonsAr.push('سعر اقتصادي مناسب');
        matchedReasonsEn.push('Budget-friendly price');
      } else if (prefs.priceTier === 'premium' && product.price >= 180) {
        score += 10;
      }

      if (store.distanceKm != null) {
        const proximityBonus = Math.max(0, 18 - store.distanceKm * 4);
        score +=
          prefs.deliveryPriority === 'fastest' ? proximityBonus * 1.4 : proximityBonus;
        if (store.distanceKm <= 1.5) {
          matchedReasonsAr.push(`قريب منك (${store.distanceKm} كم)`);
          matchedReasonsEn.push(`Very close (${store.distanceKm} km away)`);
        }
      }

      const normalizedMatch = Math.min(99, Math.max(55, Math.round(score)));
      const reasonAr =
        matchedReasonsAr.length > 0
          ? matchedReasonsAr.slice(0, 2).join(' • ')
          : `تقييم عالي (${product.rating}★) في منطقتك`;
      const reasonEn =
        matchedReasonsEn.length > 0
          ? matchedReasonsEn.slice(0, 2).join(' • ')
          : `Top rated (${product.rating}★) near you`;

      recommendations.push({
        product,
        store,
        matchScore: normalizedMatch,
        reasonAr,
        reasonEn,
      });
    }

    recommendations.sort((a, b) => b.matchScore - a.matchScore);
    return recommendations.slice(0, limit);
  }
}
