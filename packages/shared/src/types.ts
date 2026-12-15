export type UserRole = 'customer' | 'driver' | 'admin';

export type LanguageCode = 'ar' | 'en';

export type StoreCategory = 'restaurant' | 'supermarket' | 'pharmacy' | 'general';

export type VehicleType = 'motorcycle' | 'car' | 'bicycle';

export type PriceTier = 'budget' | 'balanced' | 'premium';

export type DeliveryPriority = 'fastest' | 'cheapest' | 'balanced';

export type OrderStatus =
  | 'pending'
  | 'assigned'
  | 'accepted'
  | 'preparing'
  | 'picked_up'
  | 'on_the_way'
  | 'delivered'
  | 'cancelled';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface AddressDetails {
  building?: string;
  floor?: string;
  apartment?: string;
  landmark?: string;
}

export interface GeocodeResult {
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
  city?: string;
  district?: string;
  source: 'nominatim' | 'local';
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: UserRole;
  lang: LanguageCode;
  createdAt: string;
  lastLat?: number | null;
  lastLng?: number | null;
  lastAddress?: string | null;
}

export interface SavedAddress extends AddressDetails {
  id: string;
  userId: string;
  label: string;
  addressText: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}

export interface Store {
  id: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: StoreCategory;
  lat: number;
  lng: number;
  addressAr: string;
  addressEn: string;
  rating: number;
  reviewCount: number;
  prepMinutes: number;
  deliveryFeeBase: number;
  imageEmoji: string;
  coverUrl: string;
  badgeAr?: string;
  badgeEn?: string;
  tags: string[];
  isOpen: boolean;
  distanceKm?: number;
  etaMinutes?: number;
  estimatedDeliveryFee?: number;
}

export interface Product {
  id: string;
  storeId: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  price: number;
  category: StoreCategory;
  tags: string[];
  imageEmoji: string;
  imageUrl: string;
  popular?: boolean;
  rating: number;
  isAvailable: boolean;
  weightKg: number;
  storeNameAr?: string;
  storeNameEn?: string;
  storeDistanceKm?: number;
}

export type GpsSource = 'live' | 'manual' | 'stored';

export interface DriverProfile {
  userId: string;
  name: string;
  phone: string;
  email: string;
  vehicleType: VehicleType;
  plateNumber: string;
  isOnline: boolean;
  isAvailable: boolean;
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
  rating: number;
  completedTrips: number;
  totalEarnings: number;
  gpsSource?: GpsSource;
  lastLiveGpsAt?: string | null;
  updatedAt: string;
}

export interface DriverMatchCandidate {
  driverId: string;
  name: string;
  phone: string;
  vehicleType: VehicleType;
  plateNumber: string;
  rating: number;
  lat: number;
  lng: number;
  distanceToStoreKm: number;
  distanceToCustomerKm: number;
  totalTripKm: number;
  etaMinutes: number;
  score: number;
  gpsSource?: GpsSource;
  lastLiveGpsAt?: string | null;
}

export interface OrderItem {
  productId: string;
  nameAr: string;
  nameEn: string;
  price: number;
  quantity: number;
  weightKg: number;
  imageEmoji: string;
  tags: string[];
}

export interface DispatchScoreInfo {
  distanceToStoreKm: number;
  distanceToCustomerKm?: number;
  totalTripKm: number;
  score: number;
  vehicleType: VehicleType;
  driverRating: number;
  gpsSource?: GpsSource;
  reasonAr: string;
  reasonEn: string;
}

export interface OrderTimelineEvent {
  status: OrderStatus;
  timestamp: string;
  noteAr: string;
  noteEn: string;
}

export interface OrderMessage {
  id: string;
  orderId: string;
  senderId: string;
  senderRole: UserRole;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface OrderReview {
  storeRating: number;
  driverRating: number;
  comment: string;
  createdAt: string;
}

export interface PromoCode {
  code: string;
  descriptionAr: string;
  descriptionEn: string;
  discountType: 'percent' | 'fixed' | 'free_delivery';
  value: number;
  minOrder: number;
  maxDiscount: number | null;
  isActive: boolean;
}

export interface UserFavorite {
  targetType: 'store' | 'product';
  targetId: string;
}

export interface Order {
  id: string;
  customerId: string;
  customerName?: string;
  customerPhone?: string;
  storeId: string;
  storeNameAr?: string;
  storeNameEn?: string;
  storeLat?: number;
  storeLng?: number;
  storeAddressAr?: string;
  storeAddressEn?: string;
  driverId: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  driverVehicle?: VehicleType | null;
  driverLat?: number | null;
  driverLng?: number | null;
  driverRating?: number | null;
  status: OrderStatus;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  promoCode: string | null;
  discountAmount: number;
  total: number;
  deliveryAddress: string;
  deliveryLat: number;
  deliveryLng: number;
  deliveryDetails: AddressDetails | null;
  paymentMethod: 'cash' | 'card';
  notes: string;
  rejectedDriverIds: string[];
  dispatchScore: DispatchScoreInfo | null;
  timeline: OrderTimelineEvent[];
  ratingGiven: OrderReview | null;
  aiAssisted: boolean;
  etaMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface PreferenceAffinityItem {
  key: string;
  weight: number;
}

export interface UserPreferences {
  userId: string;
  favoriteCategories: StoreCategory[];
  preferredTags: string[];
  priceTier: PriceTier;
  deliveryPriority: DeliveryPriority;
  dietaryNotes: string;
  updatedAt: string;
  learnedAffinities?: {
    topCategories: PreferenceAffinityItem[];
    topTags: PreferenceAffinityItem[];
    signalCount: number;
  };
}

export interface PreferenceSignal {
  id: string;
  userId: string;
  signalType: 'order' | 'ai_query' | 'like' | 'view';
  category: StoreCategory | null;
  tags: string[];
  storeId: string | null;
  productId: string | null;
  weight: number;
  createdAt: string;
}

export interface AIRecommendation {
  product: Product;
  store: Store;
  matchScore: number;
  reasonAr: string;
  reasonEn: string;
}

export interface AIChatRequest {
  message: string;
  lat?: number;
  lng?: number;
  lang?: LanguageCode;
}

export interface QuickCartBundleItem {
  productId: string;
  storeId: string;
  quantity: number;
  nameAr: string;
  nameEn: string;
  price: number;
  imageEmoji: string;
}

export interface AIChatResponse {
  provider: 'local' | 'gemini' | 'openai';
  reply: string;
  detectedIntent: {
    categories: StoreCategory[];
    tags: string[];
    maxPrice: number | null;
    prioritizeFastest: boolean;
  };
  suggestedProducts: AIRecommendation[];
  quickCartBundle: {
    storeId: string | null;
    storeNameAr: string | null;
    storeNameEn: string | null;
    items: QuickCartBundleItem[];
    bundleTotal: number;
  } | null;
}

export interface SystemMetrics {
  totalOrders: number;
  activeOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  totalRevenue: number;
  onlineDrivers: number;
  availableDrivers: number;
  totalDrivers: number;
  totalStores: number;
  totalProducts: number;
  avgDispatchDistanceKm: number;
  aiProvider: 'local' | 'gemini' | 'openai';
  geminiConfigured: boolean;
  openaiConfigured: boolean;
  connectedSockets: number;
}
