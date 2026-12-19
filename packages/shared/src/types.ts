export type UserRole = 'customer' | 'driver' | 'admin' | 'merchant';

export type PaymentMethod = 'cash' | 'card' | 'wallet' | 'instapay';

export type OrderPaymentStatus =
  | 'unpaid'
  | 'pending_verification'
  | 'paid'
  | 'refunded';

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
  storeId?: string | null;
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
  paymentMethod: PaymentMethod;
  paymentStatus?: OrderPaymentStatus;
  paymentReference?: string | null;
  instapaySender?: string | null;
  tipAmount?: number;
  surgeMultiplier?: number;
  zoneId?: string | null;
  zoneNameAr?: string | null;
  zoneNameEn?: string | null;
  scheduledFor?: string | null;
  loyaltyPointsEarned?: number;
  notes: string;
  rejectedDriverIds: string[];
  dispatchScore: DispatchScoreInfo | null;
  timeline: OrderTimelineEvent[];
  ratingGiven: OrderReview | null;
  aiAssisted: boolean;
  etaMinutes: number;
  routeDistanceKm?: number;
  routeDurationMinutes?: number;
  routeSource?: RouteSource;
  routeGeometry?: Array<[number, number]>;
  pricingBreakdown?: OrderPricingBreakdown | null;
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
  preferredKeyId?: string;
}

export interface AvailableAIModelOption {
  id: string;
  label: string;
  provider: 'auto' | 'local' | AIProviderType;
  model: string;
  inCooldown?: boolean;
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

export type AIProviderType = 'gemini' | 'groq' | 'openai';

export interface AIApiKeyRecord {
  id: string;
  label: string;
  provider: AIProviderType;
  maskedKey: string;
  model: string;
  isActive: boolean;
  priority: number;
  requestCount: number;
  errorCount: number;
  lastUsedAt: string | null;
  lastError: string | null;
  cooldownUntil: string | null;
  createdAt: string;
}

export interface WalletTopUpRequest {
  id: string;
  userId: string;
  userName?: string;
  userPhone?: string;
  amount: number;
  method: 'instapay' | 'vodafone_cash' | 'orange_cash' | 'etisalat_cash' | 'bank';
  referenceCode: string;
  senderInfo: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote: string;
  createdAt: string;
  processedAt: string | null;
}

export interface PaymentReceivingConfig {
  instapayHandle: string;
  instapayLink: string;
  instapayReceiverName: string;
  instapayWebhookConfigured?: boolean;
  vodafoneCashNumber: string;
  bankAccountInfo: string;
  paymobEnabled: boolean;
  stripeEnabled: boolean;
  minTopUpEgp: number;
}

export interface InstaPayReceipt {
  id: string;
  amount: number;
  referenceCode: string;
  senderInfo: string;
  status: 'unmatched' | 'matched';
  matchedTarget: string | null;
  createdAt: string;
}

export interface InstaPayWebhookResult {
  matched: boolean;
  matchedType: 'topup' | 'order' | 'receipt_stored';
  targetId?: string;
  receiptId: string;
  amount: number;
  referenceCode: string;
}

export interface AIChatResponse {
  provider: 'local' | 'gemini' | 'groq' | 'openai';
  usedKeyLabel?: string;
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

export interface PersistenceStatus {
  mode: 'postgres-sync' | 'volume' | 'ephemeral';
  isPersistent: boolean;
  dbPath: string;
  lastSyncedAt: string | null;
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
  aiProvider: 'local' | 'gemini' | 'groq' | 'openai';
  geminiConfigured: boolean;
  groqConfigured?: boolean;
  openaiConfigured: boolean;
  connectedSockets: number;
  activeZones?: number;
  pendingPayouts?: number;
  pendingTopups?: number;
  activeAiKeys?: number;
  phase?: number;
  persistence?: PersistenceStatus;
}

export interface DeliveryZone {
  id: string;
  nameAr: string;
  nameEn: string;
  city: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  surgeMultiplier: number;
  baseFeeOverride: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  type: 'topup' | 'order_payment' | 'refund' | 'loyalty_redeem' | 'loyalty_earn';
  amount: number;
  pointsDelta: number;
  descriptionAr: string;
  descriptionEn: string;
  orderId: string | null;
  createdAt: string;
}

export interface WalletSummary {
  userId: string;
  balance: number;
  loyaltyPoints: number;
  lifetimeEarned: number;
  updatedAt: string;
  transactions: WalletTransaction[];
}

export interface DriverPayout {
  id: string;
  driverId: string;
  driverName?: string;
  amount: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  method: 'instapay' | 'vodafone_cash' | 'bank';
  note: string;
  createdAt: string;
  processedAt: string | null;
}

export interface AppNotification {
  id: string;
  userId: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  kind: 'order' | 'wallet' | 'payout' | 'system';
  orderId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface ExecutiveAnalytics {
  totalRevenue: number;
  totalOrders: number;
  deliveredOrders: number;
  pendingPayoutsCount: number;
  pendingPayoutsAmount: number;
  totalWalletCirculation: number;
  activeZonesCount: number;
  revenueByStore: Array<{
    storeId: string;
    nameAr: string;
    nameEn: string;
    revenue: number;
    ordersCount: number;
  }>;
  revenueByCategory: Array<{
    category: StoreCategory;
    revenue: number;
    ordersCount: number;
  }>;
  paymentBreakdown: Array<{
    method: PaymentMethod;
    revenue: number;
    ordersCount: number;
  }>;
  topProducts: Array<{
    productId: string;
    nameAr: string;
    nameEn: string;
    unitsSold: number;
    revenue: number;
  }>;
  driverLeaderboard: Array<{
    userId: string;
    name: string;
    completedTrips: number;
    totalEarnings: number;
    rating: number;
  }>;
}

export interface DeliveryPricingRules {
  baseFeeEgp: number;
  includedBaseKm: number;
  perKmFeeEgp: number;
  minFeeEgp: number;
  maxFeeEgp: number;
  driverSharePct: number;
  driverFixedBonusEgp: number;
  roadFallbackFactor: number;
  applyStoreBaseOverride: boolean;
  settlementCycleDefault: 'weekly' | 'monthly';
  updatedAt?: string;
}

export type RouteSource = 'google_routes' | 'osrm' | 'fallback_road';

export interface GoogleRoutingStatus {
  enabled: boolean;
  maskedKey: string;
  updatedAt?: string | null;
}

export interface RouteDistanceResult {
  distanceKm: number;
  durationMinutes: number;
  straightLineKm: number;
  source: RouteSource;
  routeLabel?: string;
  alternativeCount?: number;
  geometry?: Array<[number, number]>;
}

export interface OrderPricingBreakdown {
  routeDistanceKm: number;
  routeDurationMinutes: number;
  straightLineKm: number;
  routeSource: RouteSource;
  baseFeeEgp: number;
  includedBaseKm: number;
  extraKm: number;
  perKmFeeEgp: number;
  distanceFeeEgp: number;
  surgeMultiplier: number;
  deliveryFeeEgp: number;
  driverSharePct: number;
  driverPayoutEgp: number;
  platformFeeEgp: number;
}

export interface DeliveryPriceEstimate {
  route: RouteDistanceResult;
  breakdown: OrderPricingBreakdown;
  zoneId: string | null;
  zoneNameAr: string | null;
  zoneNameEn: string | null;
  rules: DeliveryPricingRules;
}

export type DriverLedgerTxType =
  | 'delivery_earning'
  | 'tip_earning'
  | 'cash_collected'
  | 'bonus'
  | 'deduction'
  | 'settlement_payout';

export interface DriverLedgerTransaction {
  id: string;
  driverId: string;
  driverName?: string;
  orderId: string | null;
  settlementId: string | null;
  type: DriverLedgerTxType;
  amountEgp: number;
  grossDeliveryFeeEgp: number;
  platformCommissionEgp: number;
  cashCollectedEgp: number;
  distanceKm: number;
  descriptionAr: string;
  descriptionEn: string;
  status: 'unsettled' | 'settled';
  createdAt: string;
}

export type SettlementCycle = 'weekly' | 'monthly' | 'custom';
export type SettlementDirection =
  | 'company_pays_driver'
  | 'driver_pays_company'
  | 'balanced';
export type SettlementPaymentMethod =
  | 'instapay'
  | 'vodafone_cash'
  | 'bank'
  | 'cash_handover';

export interface DriverAccountSummary {
  driverId: string;
  driverName: string;
  phone: string;
  vehicleType: VehicleType;
  isOnline: boolean;
  completedTrips: number;
  totalRoadKm: number;
  unsettledTxCount: number;
  unsettledOrderCount: number;
  unsettledEarningsEgp: number;
  unsettledTipsEgp: number;
  unsettledAdjustmentsEgp: number;
  unsettledCashCollectedEgp: number;
  unsettledPlatformFeeEgp: number;
  netBalanceEgp: number;
  direction: SettlementDirection;
  lifetimeEarningsEgp: number;
  lifetimeSettledEgp: number;
  lastSettlementAt: string | null;
}

export interface DriverSettlementPreview {
  driverId: string;
  driverName: string;
  cycle: SettlementCycle;
  periodStart: string;
  periodEnd: string;
  transactionIds: string[];
  orderCount: number;
  totalRoadKm: number;
  grossDeliveryFeesEgp: number;
  driverEarningsEgp: number;
  tipsTotalEgp: number;
  cashCollectedEgp: number;
  platformCommissionEgp: number;
  adjustmentsNetEgp: number;
  netSettlementEgp: number;
  direction: SettlementDirection;
}

export interface DriverSettlement {
  id: string;
  driverId: string;
  driverName: string;
  cycle: SettlementCycle;
  periodStart: string;
  periodEnd: string;
  orderCount: number;
  totalRoadKm: number;
  grossDeliveryFeesEgp: number;
  driverEarningsEgp: number;
  tipsTotalEgp: number;
  cashCollectedEgp: number;
  platformCommissionEgp: number;
  adjustmentsNetEgp: number;
  netSettlementEgp: number;
  direction: SettlementDirection;
  method: SettlementPaymentMethod;
  referenceCode: string;
  notes: string;
  status: 'completed';
  createdBy: string;
  createdAt: string;
}
