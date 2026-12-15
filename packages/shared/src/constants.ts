import type {
  DeliveryPriority,
  OrderStatus,
  PriceTier,
  StoreCategory,
  VehicleType,
} from './types.js';

export const STORE_CATEGORY_LABELS: Record<
  StoreCategory,
  { ar: string; en: string; emoji: string }
> = {
  restaurant: { ar: 'مطاعم', en: 'Restaurants', emoji: '🍽️' },
  supermarket: { ar: 'سوبرماركت', en: 'Supermarkets', emoji: '🛒' },
  pharmacy: { ar: 'صيدليات', en: 'Pharmacies', emoji: '💊' },
  general: { ar: 'متاجر متنوعة', en: 'Specialty Stores', emoji: '🛍️' },
};

export const VEHICLE_LABELS: Record<
  VehicleType,
  { ar: string; en: string; emoji: string }
> = {
  motorcycle: { ar: 'موتوسيكل', en: 'Motorcycle', emoji: '🛵' },
  car: { ar: 'سيارة', en: 'Car', emoji: '🚗' },
  bicycle: { ar: 'دراجة', en: 'Bicycle', emoji: '🚲' },
};

export const ORDER_STATUS_LABELS: Record<
  OrderStatus,
  { ar: string; en: string }
> = {
  pending: { ar: 'قيد الانتظار', en: 'Pending' },
  assigned: { ar: 'تم تعيين دليفري', en: 'Driver Assigned' },
  accepted: { ar: 'قبل الدليفري الطلب', en: 'Driver Accepted' },
  preparing: { ar: 'جاري تجهيز الطلب', en: 'Preparing' },
  picked_up: { ar: 'تم الاستلام من المتجر', en: 'Picked Up' },
  on_the_way: { ar: 'في الطريق إليك', en: 'On The Way' },
  delivered: { ar: 'تم التوصيل', en: 'Delivered' },
  cancelled: { ar: 'ملغي', en: 'Cancelled' },
};

export const PRICE_TIER_LABELS: Record<PriceTier, { ar: string; en: string }> = {
  budget: { ar: 'اقتصادي', en: 'Budget' },
  balanced: { ar: 'متوازن', en: 'Balanced' },
  premium: { ar: 'فاخر', en: 'Premium' },
};

export const PRIORITY_LABELS: Record<
  DeliveryPriority,
  { ar: string; en: string }
> = {
  fastest: { ar: 'الأسرع وصولاً', en: 'Fastest' },
  cheapest: { ar: 'الأقل تكلفة', en: 'Cheapest' },
  balanced: { ar: 'متوازن', en: 'Balanced' },
};

export const PREFERENCE_TAGS: Array<{
  key: string;
  ar: string;
  en: string;
  emoji: string;
}> = [
  { key: 'healthy', ar: 'صحي', en: 'Healthy', emoji: '🥗' },
  { key: 'spicy', ar: 'حار', en: 'Spicy', emoji: '🌶️' },
  { key: 'fast', ar: 'سريع', en: 'Fast', emoji: '⚡' },
  { key: 'sweet', ar: 'حلويات', en: 'Sweet', emoji: '🍰' },
  { key: 'organic', ar: 'أورجانيك', en: 'Organic', emoji: '🌿' },
  { key: 'medicine', ar: 'أدوية وعناية', en: 'Medicine & Care', emoji: '💊' },
  { key: 'daily', ar: 'مقاضي يومية', en: 'Daily Essentials', emoji: '🥛' },
  { key: 'grill', ar: 'مشويات', en: 'Grill', emoji: '🍖' },
  { key: 'coffee', ar: 'قهوة ومشروبات', en: 'Coffee & Drinks', emoji: '☕' },
  { key: 'budget', ar: 'سعر اقتصادي', en: 'Budget Friendly', emoji: '💸' },
  { key: 'premium', ar: 'مميز وفاخر', en: 'Premium', emoji: '✨' },
  { key: 'family', ar: 'حجم عائلي', en: 'Family Size', emoji: '👨‍👩‍👧‍👦' },
];

export const DEFAULT_CAIRO_CENTER = {
  lat: 30.0444,
  lng: 31.2357,
};
