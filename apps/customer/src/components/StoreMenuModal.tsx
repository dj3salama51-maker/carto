import { useMemo, useState } from 'react';
import {
  Clock,
  Flame,
  Heart,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  PREFERENCE_TAGS,
  type LanguageCode,
  type Product,
  type Store,
} from '@carto/shared';
import { SmartImage } from './SmartImage';

interface StoreMenuModalProps {
  lang: LanguageCode;
  activeStore: {
    store: Store;
    products: Product[];
  };
  onClose: () => void;
  storeMenuSearch: string;
  setStoreMenuSearch: (q: string) => void;
  getProductQtyInCart: (productId: string) => number;
  onAddProduct: (product: Product, store: Store) => void;
  onUpdateCartQty: (productId: string, delta: number) => void;
  onOpenCart: () => void;
  cartCount: number;
  cartSubtotal: number;
  cartStoreName: string | null;
  isStoreFavorited: boolean;
  onToggleStoreFavorite: () => void;
  isProductFavorited: (productId: string) => boolean;
  onToggleProductFavorite: (productId: string) => void;
  egpLabel: string;
  kmLabel: string;
  minLabel: string;
  addToCartLabel: string;
}

const TAG_META: Record<string, { ar: string; en: string; emoji: string }> = {
  ...Object.fromEntries(
    PREFERENCE_TAGS.map((t) => [t.key, { ar: t.ar, en: t.en, emoji: t.emoji }])
  ),
  coffee: { ar: 'قهوة ومشروبات', en: 'Coffee & Drinks', emoji: '☕' },
  daily: { ar: 'أساسي ويومي', en: 'Daily Picks', emoji: '✨' },
  family: { ar: 'عائلي ومشاركة', en: 'Family & Sharing', emoji: '👨‍👩‍👧' },
};

/**
 * Rich store menu sheet with dynamic category pills, search, product quick-view, and floating cart CTA.
 */
export function StoreMenuModal({
  lang,
  activeStore,
  onClose,
  storeMenuSearch,
  setStoreMenuSearch,
  getProductQtyInCart,
  onAddProduct,
  onUpdateCartQty,
  onOpenCart,
  cartCount,
  cartSubtotal,
  cartStoreName,
  isStoreFavorited,
  onToggleStoreFavorite,
  isProductFavorited,
  onToggleProductFavorite,
  egpLabel,
  kmLabel,
  minLabel,
  addToCartLabel,
}: StoreMenuModalProps) {
  const { store, products } = activeStore;
  const [selectedTag, setSelectedTag] = useState<'all' | 'popular' | string>('all');
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [quickViewQty, setQuickViewQty] = useState(1);

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      for (const tag of p.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7)
      .map(([key]) => key);
  }, [products]);

  const popularCount = useMemo(
    () => products.filter((p) => p.popular).length,
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = storeMenuSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedTag === 'popular' && !p.popular) return false;
      if (selectedTag !== 'all' && selectedTag !== 'popular' && !p.tags.includes(selectedTag)) {
        return false;
      }
      if (!q) return true;
      return (
        p.nameAr.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        p.descriptionAr.toLowerCase().includes(q) ||
        p.descriptionEn.toLowerCase().includes(q)
      );
    });
  }, [products, selectedTag, storeMenuSearch]);

  const openQuickView = (product: Product) => {
    setQuickViewProduct(product);
    setQuickViewQty(1);
  };

  const addQuickViewToCart = () => {
    if (!quickViewProduct) return;
    for (let i = 0; i < quickViewQty; i++) {
      onAddProduct(quickViewProduct, store);
    }
    setQuickViewProduct(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0D132B]/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative bg-slate-50 w-full max-w-3xl rounded-t-[32px] sm:rounded-[32px] max-h-[92vh] flex flex-col overflow-hidden shadow-[0_32px_70px_-12px_rgba(0,0,0,0.6)] border border-white/25 animate-carto-sheet-up"
      >
        {/* Store Hero Header */}
        <div className="relative h-48 sm:h-56 shrink-0 bg-[#111834] overflow-hidden">
          <SmartImage
            src={store.coverUrl}
            alt={store.nameEn}
            emoji={store.imageEmoji}
            className="w-full h-full opacity-45 scale-105 blur-[1px]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D132B] via-[#111834]/70 to-[#111834]/35" />

          {/* Top Action Bar */}
          <div className="absolute top-3.5 inset-x-4 flex items-center justify-between">
            <span
              className={`px-3 py-1 rounded-full text-[11px] font-extrabold backdrop-blur-md border flex items-center gap-1.5 ${
                store.isOpen
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                  : 'bg-rose-500/20 text-rose-200 border-rose-400/40'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  store.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                }`}
              />
              {store.isOpen
                ? lang === 'ar'
                  ? 'مفتوح الآن'
                  : 'Open Now'
                : lang === 'ar'
                ? 'مغلق حالياً'
                : 'Closed'}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleStoreFavorite}
                aria-label="Favorite store"
                className="w-9 h-9 rounded-full bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center shadow-lg active:scale-90 transition"
              >
                <Heart
                  className={`w-4 h-4 ${
                    isStoreFavorited ? 'fill-rose-500 text-rose-500' : 'text-slate-700'
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className="w-9 h-9 rounded-full bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center shadow-lg active:scale-90 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Store Emblem & Details */}
          <div className="absolute bottom-4 inset-x-4 sm:inset-x-6 flex items-end gap-3.5 text-white">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white p-1 shadow-2xl border-2 border-white/80 shrink-0 overflow-hidden">
              <SmartImage
                src={store.coverUrl}
                alt={store.nameEn}
                emoji={store.imageEmoji}
                fit="contain"
                className="w-full h-full rounded-xl"
              />
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-extrabold text-lg sm:text-2xl leading-tight truncate">
                  {lang === 'ar' ? store.nameAr : store.nameEn}
                </h3>
                {(store.badgeAr || store.badgeEn) && (
                  <span className="px-2.5 py-0.5 rounded-full bg-violet-500/80 text-white text-[10px] font-extrabold border border-violet-300/40">
                    {lang === 'ar' ? store.badgeAr : store.badgeEn}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-200 font-semibold">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-teal-300" />
                  {lang === 'ar' ? store.addressAr : store.addressEn}
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1 text-amber-300 font-extrabold">
                  <Star className="w-3.5 h-3.5 fill-amber-300" />
                  {store.rating} ({store.reviewCount})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] font-extrabold">
                {store.distanceKm != null && (
                  <span className="px-2 py-0.5 rounded-lg bg-white/15 backdrop-blur">
                    📍 {store.distanceKm} {kmLabel}
                  </span>
                )}
                {store.etaMinutes != null && (
                  <span className="px-2 py-0.5 rounded-lg bg-white/15 backdrop-blur inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-teal-300" />
                    {store.etaMinutes} {minLabel}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-lg bg-teal-400/20 text-teal-200 border border-teal-300/30">
                  🛵 {store.estimatedDeliveryFee ?? store.deliveryFeeBase} {egpLabel}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Search + Menu Category Chips */}
        <div className="bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 py-3 space-y-2.5 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-violet-500 absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              type="text"
              value={storeMenuSearch}
              onChange={(e) => setStoreMenuSearch(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? `ابحث في منيو ${store.nameAr} (${products.length} صنف)...`
                  : `Search ${store.nameEn} menu (${products.length} items)...`
              }
              className="w-full ps-10 pe-9 py-2.5 rounded-2xl border border-slate-200 bg-slate-50 text-xs sm:text-sm font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
            {storeMenuSearch && (
              <button
                type="button"
                onClick={() => setStoreMenuSearch('')}
                className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setSelectedTag('all')}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap border transition shrink-0 ${
                selectedTag === 'all'
                  ? 'bg-[#111834] text-white border-[#111834] shadow-sm'
                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70'
              }`}
            >
              ✨ {lang === 'ar' ? `الكل (${products.length})` : `All (${products.length})`}
            </button>

            {popularCount > 0 && (
              <button
                type="button"
                onClick={() => setSelectedTag('popular')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap border transition shrink-0 inline-flex items-center gap-1 ${
                  selectedTag === 'popular'
                    ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white border-orange-500 shadow-sm'
                    : 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                {lang === 'ar' ? `الأكثر طلباً (${popularCount})` : `Popular (${popularCount})`}
              </button>
            )}

            {availableTags.map((tagKey) => {
              const meta = TAG_META[tagKey];
              const active = selectedTag === tagKey;
              return (
                <button
                  key={tagKey}
                  type="button"
                  onClick={() => setSelectedTag(tagKey)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap border transition shrink-0 ${
                    active
                      ? 'bg-teal-600 text-white border-teal-600 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {meta ? `${meta.emoji} ${lang === 'ar' ? meta.ar : meta.en}` : `#${tagKey}`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Products Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-24">
          {filteredProducts.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
              <div className="text-4xl">🍽️</div>
              <div className="font-extrabold text-sm text-slate-800">
                {lang === 'ar'
                  ? 'لا توجد أصناف مطابقة لبحثك'
                  : 'No menu items match your filter'}
              </div>
              <button
                type="button"
                onClick={() => {
                  setStoreMenuSearch('');
                  setSelectedTag('all');
                }}
                className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-extrabold"
              >
                {lang === 'ar' ? 'عرض كل الأصناف' : 'Show all items'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {filteredProducts.map((product) => {
                const qty = getProductQtyInCart(product.id);
                const liked = isProductFavorited(product.id);
                return (
                  <div
                    key={product.id}
                    onClick={() => openQuickView(product)}
                    className={`cursor-pointer group bg-white rounded-3xl border p-3 flex items-stretch gap-3 transition-all duration-200 hover:shadow-lg ${
                      qty > 0
                        ? 'border-teal-400 ring-2 ring-teal-500/15 shadow-sm'
                        : 'border-slate-200/90 hover:border-violet-300'
                    } ${!product.isAvailable ? 'opacity-60' : ''}`}
                  >
                    {/* Crisp Product Photo */}
                    <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden shrink-0 bg-slate-100">
                      <SmartImage
                        src={product.imageUrl}
                        alt={product.nameEn}
                        emoji={product.imageEmoji}
                        className="w-full h-full group-hover:scale-105 transition duration-300"
                      />
                      {product.popular && (
                        <span className="absolute top-1.5 start-1.5 px-2 py-0.5 rounded-full bg-amber-400/95 text-slate-950 text-[9px] font-extrabold shadow">
                          🔥 {lang === 'ar' ? 'مميز' : 'Top'}
                        </span>
                      )}
                      {qty > 0 && (
                        <span className="absolute bottom-1.5 end-1.5 w-6 h-6 rounded-full bg-teal-600 text-white text-[11px] font-extrabold flex items-center justify-center shadow-md border border-white">
                          {qty}
                        </span>
                      )}
                    </div>

                    {/* Product Info + Instant Stepper */}
                    <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                      <div>
                        <div className="flex items-start justify-between gap-1.5">
                          <h4 className="font-extrabold text-sm text-slate-900 line-clamp-1">
                            {lang === 'ar' ? product.nameAr : product.nameEn}
                          </h4>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleProductFavorite(product.id);
                            }}
                            aria-label="Favorite item"
                            className="p-1 rounded-lg hover:bg-slate-100 shrink-0"
                          >
                            <Heart
                              className={`w-3.5 h-3.5 ${
                                liked ? 'fill-rose-500 text-rose-500' : 'text-slate-400'
                              }`}
                            />
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5 leading-relaxed">
                          {lang === 'ar' ? product.descriptionAr : product.descriptionEn}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2">
                        <div className="font-extrabold text-sm sm:text-base text-[#111834]">
                          {product.price}{' '}
                          <span className="text-[11px] font-bold text-slate-500">
                            {egpLabel}
                          </span>
                        </div>

                        {!product.isAvailable ? (
                          <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-500 text-[10px] font-bold">
                            {lang === 'ar' ? 'غير متاح' : 'Sold out'}
                          </span>
                        ) : qty > 0 ? (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 bg-teal-50 border border-teal-200 rounded-xl p-0.5"
                          >
                            <button
                              type="button"
                              onClick={() => onUpdateCartQty(product.id, -1)}
                              className="w-7 h-7 rounded-lg bg-white hover:bg-slate-100 text-slate-800 flex items-center justify-center shadow-sm active:scale-90 transition"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-extrabold text-xs text-teal-900 w-5 text-center">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => onAddProduct(product, store)}
                              className="w-7 h-7 rounded-lg bg-teal-600 hover:bg-teal-700 text-white flex items-center justify-center shadow-sm active:scale-90 transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddProduct(product, store);
                            }}
                            className="carto-3d-pill px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#111834] to-violet-700 hover:from-violet-800 hover:to-violet-600 text-white text-xs font-extrabold flex items-center gap-1 shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{addToCartLabel}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Floating View Cart Bar inside Store Modal */}
        {cartCount > 0 && (
          <div className="absolute bottom-3 inset-x-4 sm:inset-x-6 pointer-events-none">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCart();
              }}
              className="pointer-events-auto w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[#111834] via-violet-800 to-teal-700 text-white shadow-[0_18px_40px_-8px_rgba(17,24,52,0.7)] border border-white/20 flex items-center justify-between gap-3 active:scale-[0.99] transition animate-carto-pop"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center font-extrabold text-xs shrink-0">
                  {cartCount}
                </span>
                <div className="text-start min-w-0">
                  <div className="font-extrabold text-xs sm:text-sm truncate">
                    {lang === 'ar' ? 'عرض السلة وإتمام الطلب' : 'View Cart & Checkout'}
                  </div>
                  {cartStoreName && (
                    <div className="text-[10px] text-teal-200 truncate">
                      {cartStoreName}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 font-extrabold text-sm shrink-0">
                <span>
                  {cartSubtotal} {egpLabel}
                </span>
                <ShoppingBag className="w-4 h-4 text-teal-300" />
              </div>
            </button>
          </div>
        )}

        {/* Product Quick-View Sheet */}
        {quickViewProduct && (
          <div
            onClick={() => setQuickViewProduct(null)}
            className="absolute inset-0 z-20 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-5"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl animate-carto-sheet-up"
            >
              <div className="relative h-56 bg-slate-100">
                <SmartImage
                  src={quickViewProduct.imageUrl}
                  alt={quickViewProduct.nameEn}
                  emoji={quickViewProduct.imageEmoji}
                  className="w-full h-full"
                />
                <button
                  type="button"
                  onClick={() => setQuickViewProduct(null)}
                  className="absolute top-3 end-3 w-9 h-9 rounded-full bg-white/90 text-slate-900 flex items-center justify-center shadow"
                >
                  <X className="w-4 h-4" />
                </button>
                {quickViewProduct.popular && (
                  <span className="absolute top-3 start-3 px-3 py-1 rounded-full bg-amber-400 text-slate-950 text-xs font-extrabold shadow">
                    🔥 {lang === 'ar' ? 'الأكثر طلباً' : 'Popular'}
                  </span>
                )}
              </div>

              <div className="p-5 space-y-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-extrabold text-lg text-slate-900">
                      {lang === 'ar' ? quickViewProduct.nameAr : quickViewProduct.nameEn}
                    </h4>
                    <div className="font-extrabold text-lg text-teal-700 shrink-0">
                      {quickViewProduct.price} {egpLabel}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {lang === 'ar'
                      ? quickViewProduct.descriptionAr
                      : quickViewProduct.descriptionEn}
                  </p>
                </div>

                {quickViewProduct.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {quickViewProduct.tags.map((tk) => {
                      const meta = TAG_META[tk];
                      return (
                        <span
                          key={tk}
                          className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold"
                        >
                          {meta ? `${meta.emoji} ${lang === 'ar' ? meta.ar : meta.en}` : `#${tk}`}
                        </span>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2 bg-slate-100 rounded-2xl p-1">
                    <button
                      type="button"
                      onClick={() => setQuickViewQty((q) => Math.max(1, q - 1))}
                      className="w-9 h-9 rounded-xl bg-white text-slate-900 flex items-center justify-center shadow-sm"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="font-extrabold text-sm w-6 text-center">
                      {quickViewQty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuickViewQty((q) => q + 1)}
                      className="w-9 h-9 rounded-xl bg-white text-slate-900 flex items-center justify-center shadow-sm"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!quickViewProduct.isAvailable}
                    onClick={addQuickViewToCart}
                    className="carto-3d-pill flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-[#111834] to-violet-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4 text-teal-300" />
                    <span>
                      {lang === 'ar' ? 'أضف للسلة' : 'Add to Cart'} •{' '}
                      {quickViewProduct.price * quickViewQty} {egpLabel}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
