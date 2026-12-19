import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  ArrowUpDown,
  Bell,
  Bike,
  Bot,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  Clock,
  Gift,
  Heart,
  Home,
  Languages,
  LogOut,
  MapPin,
  MessageSquare,
  Minus,
  Navigation,
  Package,
  Phone,
  Plus,
  Radar,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Star,
  Store as StoreIcon,
  Tag,
  Trash2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  calculateDeliveryFee,
  DEFAULT_CAIRO_CENTER,
  haversineDistanceKm,
  ORDER_STATUS_LABELS,
  PREFERENCE_TAGS,
  PRIORITY_LABELS,
  PRICE_TIER_LABELS,
  STORE_CATEGORY_LABELS,
  VEHICLE_LABELS,
  type AIChatResponse,
  type AIRecommendation,
  type AppNotification,
  type DeliveryPriceEstimate,
  type DeliveryZone,
  type DriverMatchCandidate,
  type GeocodeResult,
  type LanguageCode,
  type Order,
  type OrderMessage,
  type OrderStatus,
  type PaymentMethod,
  type PaymentReceivingConfig,
  type Product,
  type PromoCode,
  type RouteDistanceResult,
  type SavedAddress,
  type Store,
  type StoreCategory,
  type UserFavorite,
  type UserPreferences,
  type UserProfile,
  type WalletSummary,
  type WalletTopUpRequest,
} from '@carto/shared';
import { apiRequest } from './api';
import { InstallAppButton } from './components/InstallAppButton';
import { AddressPickerModal, type ActiveDeliveryLocation } from './components/AddressPickerModal';
import { AuthScreen } from './components/AuthScreen';
import { CartoMap, type MapMarker, type MapPolylineSegment } from './components/CartoMap';
import { FloatingAIRobot } from './components/FloatingAIRobot';
import { InstaPayPayCard } from './components/InstaPayPayCard';
import { MobileHeroSlider } from './components/MobileHeroSlider';
import { OrderChatDrawer } from './components/OrderChatDrawer';
import { SmartImage } from './components/SmartImage';
import { StoreMenuModal } from './components/StoreMenuModal';
import { getText } from './i18n';

type CustomerTab = 'home' | 'ai' | 'cart' | 'orders' | 'prefs';

interface CartEntry {
  product: Product;
  quantity: number;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  response?: AIChatResponse;
}

const SOCKET_URL = import.meta.env.VITE_API_URL ?? '';

const ORDER_STEPS: OrderStatus[] = [
  'assigned',
  'accepted',
  'preparing',
  'picked_up',
  'on_the_way',
  'delivered',
];

const LAST_GPS_STORAGE_KEY = 'carto_customer_last_gps';

function loadInitialSavedGps(): {
  location: ActiveDeliveryLocation;
  hasSaved: boolean;
} {
  try {
    const raw = localStorage.getItem(LAST_GPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ActiveDeliveryLocation>;
      if (
        typeof parsed.lat === 'number' &&
        typeof parsed.lng === 'number' &&
        typeof parsed.address === 'string'
      ) {
        return {
          location: {
            lat: parsed.lat,
            lng: parsed.lng,
            address: parsed.address,
            label: parsed.label ?? 'المنزل',
            building: parsed.building ?? '',
            floor: parsed.floor ?? '',
            apartment: parsed.apartment ?? '',
            landmark: parsed.landmark ?? '',
          },
          hasSaved: true,
        };
      }
    }
  } catch {
    // Ignore invalid storage
  }
  return {
    location: {
      lat: DEFAULT_CAIRO_CENTER.lat,
      lng: DEFAULT_CAIRO_CENTER.lng,
      address: 'وسط البلد - شارع طلعت حرب، القاهرة',
      label: 'المنزل',
      building: '14',
      floor: '4',
      apartment: '12',
      landmark: 'بجوار ميدان طلعت حرب',
    },
    hasSaved: false,
  };
}

export default function App() {
  const [lang, setLang] = useState<LanguageCode>('ar');
  const t = getText(lang);

  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem('carto_customer_token')
  );
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    password: '',
    name: '',
    phone: '+201001234567',
  });
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<CustomerTab>('home');
  const [toast, setToast] = useState<string | null>(null);

  // Structured Delivery Location & Address Picker
  const initialGps = useMemo(() => loadInitialSavedGps(), []);
  const [gps, setGps] = useState<ActiveDeliveryLocation>(initialGps.location);
  const [gpsMode, setGpsMode] = useState<'live' | 'saved' | 'manual'>(
    initialGps.hasSaved ? 'saved' : 'saved'
  );
  const [gpsModalOpen, setGpsModalOpen] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const manualOverrideRef = useRef(false);
  const autoGpsTriedRef = useRef(false);

  // Catalog, Promos, Favorites & AI Recommendations
  const [stores, setStores] = useState<Store[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [storeSort, setStoreSort] = useState<'nearest' | 'fastest' | 'rating' | 'fee'>('nearest');
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [favorites, setFavorites] = useState<UserFavorite[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<StoreCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [recommendations, setRecommendations] = useState<AIRecommendation[]>([]);
  const [onlineDriversCount, setOnlineDriversCount] = useState<number>(0);

  // Store Modal
  const [activeStore, setActiveStore] = useState<{
    store: Store;
    products: Product[];
  } | null>(null);
  const [storeMenuSearch, setStoreMenuSearch] = useState('');

  // Cart & Promo Checkout
  const [cartStore, setCartStore] = useState<Store | null>(null);
  const [cartItems, setCartItems] = useState<CartEntry[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [checkoutInstaPayRef, setCheckoutInstaPayRef] = useState('');
  const [checkoutInstaPaySender, setCheckoutInstaPaySender] = useState('');
  const [orderInstaPayRef, setOrderInstaPayRef] = useState('');
  const [orderInstaPaySender, setOrderInstaPaySender] = useState('');
  const [submittingInstaPay, setSubmittingInstaPay] = useState(false);
  const [tipAmount, setTipAmount] = useState<number>(0);
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [scheduledFor, setScheduledFor] = useState<string>('');
  const [activeZone, setActiveZone] = useState<DeliveryZone | null>(null);
  const [routeEstimate, setRouteEstimate] = useState<DeliveryPriceEstimate | null>(null);
  const [orderNotes, setOrderNotes] = useState('');

  // Phase 3 & Production: Wallet, Real Top-Up Requests, Loyalty & Notifications
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [walletBusy, setWalletBusy] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<PaymentReceivingConfig | null>(null);
  const [topupRequests, setTopupRequests] = useState<WalletTopUpRequest[]>([]);
  const [topupForm, setTopupForm] = useState<{
    amount: string;
    method: 'instapay' | 'vodafone_cash' | 'orange_cash' | 'etisalat_cash' | 'bank';
    referenceCode: string;
    senderInfo: string;
  }>({
    amount: '',
    method: 'instapay',
    referenceCode: '',
    senderInfo: '',
  });
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountAmount: number;
  } | null>(null);
  const [promoError, setPromoError] = useState('');
  const [aiAssistedOrder, setAiAssistedOrder] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [nearestCandidates, setNearestCandidates] = useState<DriverMatchCandidate[]>([]);

  // AI Assistant Chat
  const [aiMessages, setAiMessages] = useState<ChatMessage[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiSending, setAiSending] = useState(false);

  // Orders, Live Tracking, In-Order Chat & Ratings
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [showTimeline, setShowTimeline] = useState(false);
  const [chatOrderId, setChatOrderId] = useState<string | null>(null);
  const [liveOrderMessages, setLiveOrderMessages] = useState<OrderMessage[]>([]);
  const [liveDriverPos, setLiveDriverPos] = useState<
    Record<string, { lat: number; lng: number }>
  >({});
  const [liveDriverRoute, setLiveDriverRoute] = useState<{
    orderId: string;
    target: 'store' | 'customer';
    route: RouteDistanceResult | null;
  }>({ orderId: '', target: 'store', route: null });
  const lastRouteKeyRef = useRef<string>('');

  // Review draft for delivered order
  const [reviewDraft, setReviewDraft] = useState({
    storeRating: 5,
    driverRating: 5,
    comment: '',
  });
  const [submittingReview, setSubmittingReview] = useState(false);

  // Preferences
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const prevOrderStatusRef = useRef<Record<string, OrderStatus>>({});
  const selectedOrderIdRef = useRef<string | null>(selectedOrderId);
  selectedOrderIdRef.current = selectedOrderId;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const langRef = useRef(lang);
  langRef.current = lang;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const notifyOrderStatusChange = useCallback((incoming: Order) => {
    const prev = prevOrderStatusRef.current[incoming.id];
    prevOrderStatusRef.current[incoming.id] = incoming.status;
    if (prev && prev !== incoming.status) {
      const label =
        langRef.current === 'ar'
          ? ORDER_STATUS_LABELS[incoming.status].ar
          : ORDER_STATUS_LABELS[incoming.status].en;
      showToastRef.current(`🔄 ${incoming.id}: ${label}`);
    }
  }, []);

  const loadCatalogAndRecs = useCallback(async () => {
    if (!token) return;
    try {
      const [storesRes, recsRes, promosRes, driversRes] = await Promise.all([
        apiRequest<{ stores: Store[] }>(
          `/api/stores?lat=${gps.lat}&lng=${gps.lng}&category=${selectedCategory}&search=${encodeURIComponent(
            searchQuery
          )}`,
          {},
          token
        ),
        apiRequest<{ recommendations: AIRecommendation[] }>(
          `/api/recommendations?lat=${gps.lat}&lng=${gps.lng}&limit=6`,
          {},
          token
        ),
        apiRequest<{ promos: PromoCode[] }>('/api/promos', {}, token),
        apiRequest<{ drivers: Array<{ userId: string }> }>(
          '/api/geo/drivers?onlineOnly=true',
          {},
          token
        ),
      ]);
      setStores(storesRes.stores);
      setRecommendations(recsRes.recommendations);
      setPromos(promosRes.promos);
      setOnlineDriversCount(driversRes.drivers.length);
    } catch {
      // ignore background error
    } finally {
      setCatalogLoading(false);
    }
  }, [token, gps.lat, gps.lng, selectedCategory, searchQuery]);

  const persistCustomerLocation = useCallback(
    async (
      loc: ActiveDeliveryLocation,
      mode: 'live' | 'saved' | 'manual'
    ) => {
      setGps(loc);
      setGpsMode(mode);
      try {
        localStorage.setItem(LAST_GPS_STORAGE_KEY, JSON.stringify(loc));
      } catch {
        // ignore storage quota errors
      }
      if (token) {
        apiRequest(
          '/api/auth/me/location',
          {
            method: 'PUT',
            body: JSON.stringify({
              lat: loc.lat,
              lng: loc.lng,
              address: loc.address,
            }),
          },
          token
        ).catch(() => {
          // non-blocking background persistence
        });
      }
    },
    [token]
  );

  const loadUserWorkspace = useCallback(async () => {
    if (!token) return;
    try {
      const [meRes, prefsRes, addrRes, ordersRes, favRes, walletRes, notifRes, payCfgRes, topupReqRes] =
        await Promise.all([
          apiRequest<{ user: UserProfile }>('/api/auth/me', {}, token),
          apiRequest<{ preferences: UserPreferences }>('/api/preferences', {}, token),
          apiRequest<{ addresses: SavedAddress[] }>('/api/addresses', {}, token),
          apiRequest<{ orders: Order[] }>('/api/orders', {}, token),
          apiRequest<{ favorites: UserFavorite[] }>('/api/favorites', {}, token),
          apiRequest<{ wallet: WalletSummary }>('/api/wallet', {}, token).catch(
            () => ({ wallet: null })
          ),
          apiRequest<{ notifications: AppNotification[]; unreadCount: number }>(
            '/api/notifications',
            {},
            token
          ).catch(() => ({ notifications: [], unreadCount: 0 })),
          apiRequest<{ config: PaymentReceivingConfig }>(
            '/api/wallet/payment-config',
            {},
            token
          ).catch(() => ({ config: null })),
          apiRequest<{ requests: WalletTopUpRequest[] }>(
            '/api/wallet/topup-requests',
            {},
            token
          ).catch(() => ({ requests: [] })),
        ]);
      setUser(meRes.user);
      if (walletRes.wallet) setWallet(walletRes.wallet);
      if (payCfgRes.config) setPaymentConfig(payCfgRes.config);
      setTopupRequests(topupReqRes.requests);
      setNotifications(notifRes.notifications);
      setUnreadNotifs(notifRes.unreadCount);
      if (
        !manualOverrideRef.current &&
        meRes.user.lastLat != null &&
        meRes.user.lastLng != null
      ) {
        setGps((prev) => {
          const next: ActiveDeliveryLocation = {
            ...prev,
            lat: meRes.user.lastLat!,
            lng: meRes.user.lastLng!,
            address: meRes.user.lastAddress || prev.address,
          };
          try {
            localStorage.setItem(LAST_GPS_STORAGE_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
      }
      setPrefs(prefsRes.preferences);
      setSavedAddresses(addrRes.addresses);
      for (const o of ordersRes.orders) {
        if (!prevOrderStatusRef.current[o.id]) {
          prevOrderStatusRef.current[o.id] = o.status;
        }
      }
      setOrders(ordersRes.orders);
      setFavorites(favRes.favorites);
      if (ordersRes.orders.length > 0) {
        setSelectedOrderId((curr) => curr ?? ordersRes.orders[0].id);
      }
    } catch {
      localStorage.removeItem('carto_customer_token');
      setToken(null);
      setUser(null);
    }
  }, [token]);

  const refreshOrders = useCallback(async () => {
    if (!token) return;
    try {
      const ordersRes = await apiRequest<{ orders: Order[] }>('/api/orders', {}, token);
      for (const o of ordersRes.orders) {
        notifyOrderStatusChange(o);
      }
      setOrders(ordersRes.orders);
      setLiveDriverPos((prev) => {
        const next = { ...prev };
        for (const o of ordersRes.orders) {
          if (o.driverId && o.driverLat != null && o.driverLng != null) {
            next[o.driverId] = { lat: o.driverLat, lng: o.driverLng };
          }
        }
        return next;
      });
    } catch {
      // Ignore transient network failures during background sync
    }
  }, [token, notifyOrderStatusChange]);

  const refreshOrdersRef = useRef(refreshOrders);
  refreshOrdersRef.current = refreshOrders;

  useEffect(() => {
    if (token) loadUserWorkspace();
  }, [token, loadUserWorkspace]);

  // Auto-detect customer's live GPS on app open and persist last location
  useEffect(() => {
    if (!token || !user || autoGpsTriedRef.current || manualOverrideRef.current) {
      return;
    }
    autoGpsTriedRef.current = true;
    if (!navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (manualOverrideRef.current) return;
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        let address = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        try {
          const rev = await apiRequest<{ result: GeocodeResult }>(
            `/api/geo/reverse?lat=${lat}&lng=${lng}&lang=${lang}`,
            {},
            token
          );
          address = rev.result.shortName || rev.result.displayName || address;
        } catch {
          // keep coordinate fallback
        }
        if (manualOverrideRef.current) return;
        persistCustomerLocation(
          {
            lat,
            lng,
            address,
            label: lang === 'ar' ? 'موقعي الحالي' : 'Current GPS',
          },
          'live'
        );
      },
      () => {
        // Keep last saved location gracefully if GPS permission denied
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }, [token, user, lang, persistCustomerLocation]);

  useEffect(() => {
    if (token) loadCatalogAndRecs();
  }, [token, loadCatalogAndRecs]);

  useEffect(() => {
    if (!token || tab !== 'cart' || !cartStore) {
      setNearestCandidates([]);
      return;
    }
    const heavyOrder =
      cartItems.reduce((sum, i) => sum + i.product.weightKg * i.quantity, 0) > 5;
    apiRequest<{ candidates: DriverMatchCandidate[] }>(
      `/api/geo/nearest-drivers?storeLat=${cartStore.lat}&storeLng=${cartStore.lng}&customerLat=${gps.lat}&customerLng=${gps.lng}&heavyOrder=${heavyOrder}`,
      {},
      token
    )
      .then((res) => setNearestCandidates(res.candidates))
      .catch(() => setNearestCandidates([]));

    apiRequest<{ zone: DeliveryZone | null }>(
      `/api/zones/detect?lat=${cartStore.lat}&lng=${cartStore.lng}`,
      {},
      token
    )
      .then((res) => setActiveZone(res.zone))
      .catch(() => setActiveZone(null));
  }, [token, tab, cartStore, gps.lat, gps.lng, cartItems]);

  // Socket.IO Real-Time Connection
  useEffect(() => {
    const userId = user?.id;
    if (!userId || !token) return;
    const socket = io(SOCKET_URL || window.location.origin, {
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketConnected(true);
      socket.emit('join:customer', userId);
      if (selectedOrderIdRef.current) {
        socket.emit('join:order', selectedOrderIdRef.current);
      }
      refreshOrdersRef.current();
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on('connect_error', () => {
      setSocketConnected(false);
    });

    const upsertOrder = (incoming: Order) => {
      notifyOrderStatusChange(incoming);
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === incoming.id);
        if (exists) return prev.map((o) => (o.id === incoming.id ? incoming : o));
        return [incoming, ...prev];
      });
      if (incoming.driverId && incoming.driverLat != null && incoming.driverLng != null) {
        setLiveDriverPos((prev) => ({
          ...prev,
          [incoming.driverId!]: { lat: incoming.driverLat!, lng: incoming.driverLng! },
        }));
      }
    };

    socket.on('order:created', upsertOrder);
    socket.on('order:updated', upsertOrder);
    socket.on('wallet:updated', (updatedWallet: WalletSummary) => {
      setWallet(updatedWallet);
    });
    socket.on('topup:updated', ({ topup }: { topup: WalletTopUpRequest }) => {
      setTopupRequests((prev) =>
        prev.some((r) => r.id === topup.id)
          ? prev.map((r) => (r.id === topup.id ? topup : r))
          : [topup, ...prev]
      );
      if (topup.status === 'approved') {
        showToastRef.current(
          langRef.current === 'ar'
            ? `✅ تم اعتماد شحن محفظتك بمبلغ ${topup.amount} ج.م`
            : `✅ Wallet top-up of ${topup.amount} EGP approved`
        );
      } else if (topup.status === 'rejected') {
        showToastRef.current(
          langRef.current === 'ar'
            ? `❌ تم رفض طلب الشحن (${topup.referenceCode})`
            : `❌ Top-up request rejected (${topup.referenceCode})`
        );
      }
    });
    socket.on('notification:new', (notif: AppNotification) => {
      setNotifications((prev) =>
        prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev].slice(0, 30)
      );
      setUnreadNotifs((c) => c + 1);
    });
    socket.on('order:message', (msg: OrderMessage) => {
      setLiveOrderMessages((prev) =>
        prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
      );
      if (msg.senderId !== userId) {
        showToastRef.current(
          langRef.current === 'ar'
            ? `💬 رسالة جديدة من ${msg.senderName}`
            : `💬 New message from ${msg.senderName}`
        );
      }
    });

    return () => {
      setSocketConnected(false);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user?.id, token, notifyOrderStatusChange]);

  const trackedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null,
    [orders, selectedOrderId]
  );

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !socketConnected || !trackedOrder?.id) return;
    socket.emit('join:order', trackedOrder.id);
  }, [trackedOrder?.id, socketConnected]);

  const hasActiveOrder = useMemo(
    () => orders.some((o) => !['delivered', 'cancelled'].includes(o.status)),
    [orders]
  );

  // Sync orders immediately when switching tabs / waking phone, and poll every 4s while an order is active
  useEffect(() => {
    if (!token) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshOrders();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [token, refreshOrders]);

  useEffect(() => {
    if (!token || !hasActiveOrder) return;
    const timer = setInterval(() => {
      refreshOrders();
    }, 4000);
    return () => clearInterval(timer);
  }, [token, hasActiveOrder, refreshOrders]);

  useEffect(() => {
    const socket = socketRef.current;
    const driverId = trackedOrder?.driverId;
    if (!socket || !driverId) return;

    const eventName = `driver:location:${driverId}`;
    const handler = (payload: { driverId: string; lat: number; lng: number }) => {
      setLiveDriverPos((prev) => ({
        ...prev,
        [payload.driverId]: { lat: payload.lat, lng: payload.lng },
      }));
    };

    socket.on(eventName, handler);
    return () => {
      socket.off(eventName, handler);
    };
  }, [trackedOrder?.driverId, socketConnected]);

  const isFavorited = useCallback(
    (targetType: 'store' | 'product', targetId: string) =>
      favorites.some((f) => f.targetType === targetType && f.targetId === targetId),
    [favorites]
  );

  const toggleFavorite = async (
    targetType: 'store' | 'product',
    targetId: string
  ) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ favorited: boolean }>(
        '/api/favorites/toggle',
        {
          method: 'POST',
          body: JSON.stringify({ targetType, targetId }),
        },
        token
      );
      setFavorites((prev) =>
        res.favorited
          ? [...prev, { targetType, targetId }]
          : prev.filter(
              (f) => !(f.targetType === targetType && f.targetId === targetId)
            )
      );
      if (res.favorited) {
        loadCatalogAndRecs();
      }
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const endpoint =
        authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        authMode === 'login'
          ? { email: authForm.email, password: authForm.password }
          : { ...authForm, role: 'customer', lang };
      const res = await apiRequest<{ token: string; user: UserProfile }>(
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );
      localStorage.setItem('carto_customer_token', res.token);
      setToken(res.token);
      setUser(res.user);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('carto_customer_token');
    setToken(null);
    setUser(null);
    setOrders([]);
    setCartItems([]);
    setCartStore(null);
  };

  const openStore = async (storeId: string) => {
    try {
      const res = await apiRequest<{ store: Store; products: Product[] }>(
        `/api/stores/${storeId}?lat=${gps.lat}&lng=${gps.lng}`,
        {},
        token
      );
      setStoreMenuSearch('');
      setActiveStore(res);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const getProductQtyInCart = (productId: string) =>
    cartItems.find((c) => c.product.id === productId)?.quantity ?? 0;

  const addProductToCart = (product: Product, storeObj?: Store) => {
    const resolvedStore =
      storeObj ?? stores.find((s) => s.id === product.storeId) ?? null;

    if (cartStore && resolvedStore && cartStore.id !== resolvedStore.id) {
      setCartStore(resolvedStore);
      setCartItems([{ product, quantity: 1 }]);
      setAppliedPromo(null);
      showToast(
        lang === 'ar'
          ? `تم تحديث السلة للطلب من ${resolvedStore.nameAr}`
          : `Cart switched to ${resolvedStore.nameEn}`
      );
      return;
    }

    if (!cartStore && resolvedStore) setCartStore(resolvedStore);

    setCartItems((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        return prev.map((c) =>
          c.product.id === product.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [...prev, { product, quantity: 1 }];
    });

    showToast(
      lang === 'ar'
        ? `تمت إضافة "${product.nameAr}" للسلة`
        : `Added "${product.nameEn}" to cart`
    );
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCartItems((prev) => {
      const next = prev
        .map((c) =>
          c.product.id === productId ? { ...c, quantity: c.quantity + delta } : c
        )
        .filter((c) => c.quantity > 0);
      if (next.length === 0) {
        setCartStore(null);
        setAppliedPromo(null);
      }
      return next;
    });
  };

  const handleSendAI = async (customText?: string) => {
    const message = (customText ?? aiInput).trim();
    if (!message || !token) return;

    setAiMessages((prev) => [
      ...prev,
      { id: `msg-${Date.now()}`, sender: 'user', text: message },
    ]);
    if (!customText) setAiInput('');
    setAiSending(true);

    try {
      const response = await apiRequest<AIChatResponse>(
        '/api/ai/chat',
        {
          method: 'POST',
          body: JSON.stringify({ message, lat: gps.lat, lng: gps.lng, lang }),
        },
        token
      );
      setAiMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now() + 1}`,
          sender: 'ai',
          text: response.reply,
          response,
        },
      ]);
      loadUserWorkspace();
      loadCatalogAndRecs();
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setAiSending(false);
    }
  };

  const handleApplySmartBundle = (response: AIChatResponse) => {
    if (!response.quickCartBundle || response.suggestedProducts.length === 0) return;
    const bundleStore = response.suggestedProducts[0].store;
    const entries: CartEntry[] = [];
    for (const item of response.quickCartBundle.items) {
      const match = response.suggestedProducts.find(
        (r) => r.product.id === item.productId
      );
      if (match) entries.push({ product: match.product, quantity: item.quantity });
    }
    if (entries.length > 0) {
      setCartStore(bundleStore);
      setCartItems(entries);
      setAiAssistedOrder(true);
      setAppliedPromo(null);
      setTab('cart');
      showToast(
        lang === 'ar'
          ? 'تم تجهيز الباقة الذكية في السلة!'
          : 'Smart bundle added to your cart!'
      );
    }
  };

  const cartSubtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    [cartItems]
  );

  useEffect(() => {
    if (!token || !cartStore) {
      setRouteEstimate(null);
      return;
    }
    let cancelled = false;
    apiRequest<{ estimate: DeliveryPriceEstimate }>(
      '/api/pricing/estimate',
      {
        method: 'POST',
        body: JSON.stringify({
          storeId: cartStore.id,
          toLat: gps.lat,
          toLng: gps.lng,
          includeGeometry: false,
        }),
      },
      token
    )
      .then((res) => {
        if (!cancelled) setRouteEstimate(res.estimate);
      })
      .catch(() => {
        if (!cancelled) setRouteEstimate(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, cartStore, gps.lat, gps.lng]);

  const cartDistanceKm = useMemo(() => {
    if (routeEstimate?.route?.distanceKm != null) {
      return routeEstimate.route.distanceKm;
    }
    if (!cartStore) return 0;
    return haversineDistanceKm(
      { lat: cartStore.lat, lng: cartStore.lng },
      { lat: gps.lat, lng: gps.lng }
    );
  }, [cartStore, gps.lat, gps.lng, routeEstimate]);

  const cartDeliveryFee = useMemo(() => {
    if (routeEstimate?.breakdown?.deliveryFeeEgp != null) {
      return routeEstimate.breakdown.deliveryFeeEgp;
    }
    if (!cartStore) return 0;
    return calculateDeliveryFee(cartDistanceKm, cartStore.deliveryFeeBase);
  }, [cartStore, cartDistanceKm, routeEstimate]);

  const handleValidatePromo = async (codeOverride?: string) => {
    const code = (codeOverride ?? promoInput).trim().toUpperCase();
    if (!code || !token) return;
    setPromoError('');
    try {
      const res = await apiRequest<{
        valid: boolean;
        discountAmount: number;
        reasonAr?: string;
        reasonEn?: string;
        promo?: PromoCode;
      }>(
        '/api/promos/validate',
        {
          method: 'POST',
          body: JSON.stringify({
            code,
            subtotal: cartSubtotal,
            deliveryFee: cartDeliveryFee,
          }),
        },
        token
      );
      if (!res.valid || !res.promo) {
        setAppliedPromo(null);
        setPromoError(
          (lang === 'ar' ? res.reasonAr : res.reasonEn) ?? 'Invalid promo'
        );
        return;
      }
      setPromoInput(res.promo.code);
      setAppliedPromo({
        code: res.promo.code,
        discountAmount: res.discountAmount,
      });
      showToast(
        lang === 'ar'
          ? `تم تطبيق خصم ${res.discountAmount} ج.م بنجاح!`
          : `Promo applied (-${res.discountAmount} EGP)!`
      );
    } catch (err) {
      setPromoError((err as Error).message);
    }
  };

  const handlePlaceOrder = async () => {
    if (!token || !cartStore || cartItems.length === 0) return;
    setPlacingOrder(true);
    try {
      const res = await apiRequest<{ order: Order }>(
        '/api/orders',
        {
          method: 'POST',
          body: JSON.stringify({
            storeId: cartStore.id,
            items: cartItems.map((c) => ({
              productId: c.product.id,
              quantity: c.quantity,
            })),
            deliveryAddress: gps.address,
            deliveryLat: gps.lat,
            deliveryLng: gps.lng,
            deliveryDetails: {
              building: gps.building,
              floor: gps.floor,
              apartment: gps.apartment,
              landmark: gps.landmark,
            },
            promoCode: appliedPromo?.code,
            paymentMethod,
            paymentReference:
              paymentMethod === 'instapay' && checkoutInstaPayRef.trim()
                ? checkoutInstaPayRef.trim()
                : undefined,
            instapaySender:
              paymentMethod === 'instapay' && checkoutInstaPaySender.trim()
                ? checkoutInstaPaySender.trim()
                : undefined,
            tipAmount,
            scheduledFor:
              scheduleMode === 'later' && scheduledFor ? scheduledFor : undefined,
            notes: orderNotes,
            aiAssisted: aiAssistedOrder,
          }),
        },
        token
      );
      prevOrderStatusRef.current[res.order.id] = res.order.status;
      setOrders((prev) => [res.order, ...prev]);
      setSelectedOrderId(res.order.id);
      setCartItems([]);
      setCartStore(null);
      setAppliedPromo(null);
      setPromoInput('');
      setTipAmount(0);
      setCheckoutInstaPayRef('');
      setCheckoutInstaPaySender('');
      setScheduleMode('now');
      setScheduledFor('');
      setOrderNotes('');
      setAiAssistedOrder(false);
      setTab('orders');
      refreshOrders();
      apiRequest<{ wallet: WalletSummary }>('/api/wallet', {}, token)
        .then((w) => setWallet(w.wallet))
        .catch(() => {});
      showToast(
        lang === 'ar'
          ? `تم إرسال الطلب ${res.order.id} وتعيين أقرب دليفري!`
          : `Order ${res.order.id} placed & nearest driver dispatched!`
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleSubmitOrderInstaPayRef = async (orderId: string) => {
    if (!token || !orderInstaPayRef.trim()) {
      showToast(
        lang === 'ar'
          ? 'أدخل رقم مرجع تحويل إنستا باي'
          : 'Enter InstaPay transfer reference code'
      );
      return;
    }
    setSubmittingInstaPay(true);
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/orders/${orderId}/instapay-confirm`,
        {
          method: 'POST',
          body: JSON.stringify({
            referenceCode: orderInstaPayRef.trim(),
            senderInfo: orderInstaPaySender.trim(),
          }),
        },
        token
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      setOrderInstaPayRef('');
      setOrderInstaPaySender('');
      showToast(
        res.order.paymentStatus === 'paid'
          ? lang === 'ar'
            ? '✅ تم تأكيد الدفع عبر إنستا باي تلقائياً!'
            : '✅ InstaPay payment confirmed automatically!'
          : lang === 'ar'
          ? 'تم إرسال مرجع التحويل للمراجعة ⏳'
          : 'InstaPay reference submitted for confirmation ⏳'
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSubmittingInstaPay(false);
    }
  };

  const handleReorder = async (order: Order) => {
    try {
      const storeRes = await apiRequest<{ store: Store; products: Product[] }>(
        `/api/stores/${order.storeId}?lat=${gps.lat}&lng=${gps.lng}`,
        {},
        token
      );
      const entries: CartEntry[] = [];
      for (const item of order.items) {
        const match = storeRes.products.find((p) => p.id === item.productId);
        if (match) entries.push({ product: match, quantity: item.quantity });
      }
      if (entries.length > 0) {
        setCartStore(storeRes.store);
        setCartItems(entries);
        setAppliedPromo(null);
        setTab('cart');
        showToast(
          lang === 'ar'
            ? 'تمت إعادة إضافة طلبك للسلة!'
            : 'Items added back to your cart!'
        );
      }
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSubmitReview = async (orderId: string) => {
    if (!token) return;
    setSubmittingReview(true);
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/orders/${orderId}/review`,
        {
          method: 'POST',
          body: JSON.stringify(reviewDraft),
        },
        token
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      loadCatalogAndRecs();
      showToast(
        lang === 'ar' ? 'شكراً لتقييمك! تم تحديث التقييمات' : 'Thanks for rating!'
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleSavePrefs = async () => {
    if (!token || !prefs) return;
    setSavingPrefs(true);
    try {
      const res = await apiRequest<{ preferences: UserPreferences }>(
        '/api/preferences',
        {
          method: 'PUT',
          body: JSON.stringify({
            favoriteCategories: prefs.favoriteCategories,
            preferredTags: prefs.preferredTags,
            priceTier: prefs.priceTier,
            deliveryPriority: prefs.deliveryPriority,
            dietaryNotes: prefs.dietaryNotes,
          }),
        },
        token
      );
      setPrefs(res.preferences);
      await loadCatalogAndRecs();
      showToast(t.savedSuccess);
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSavingPrefs(false);
    }
  };

  const visibleStores = useMemo(() => {
    const filtered = favoritesOnly
      ? stores.filter((s) => isFavorited('store', s.id))
      : [...stores];
    filtered.sort((a, b) => {
      if (storeSort === 'fastest') {
        return (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999);
      }
      if (storeSort === 'rating') {
        return b.rating - a.rating;
      }
      if (storeSort === 'fee') {
        return (
          (a.estimatedDeliveryFee ?? a.deliveryFeeBase) -
          (b.estimatedDeliveryFee ?? b.deliveryFeeBase)
        );
      }
      return (a.distanceKm ?? 999) - (b.distanceKm ?? 999);
    });
    return filtered;
  }, [stores, favoritesOnly, isFavorited, storeSort]);

  // Auth Screen
  if (!token || !user) {
    return (
      <AuthScreen
        lang={lang}
        onToggleLang={() => setLang(lang === 'ar' ? 'en' : 'ar')}
        authMode={authMode}
        setAuthMode={setAuthMode}
        authForm={authForm}
        setAuthForm={setAuthForm}
        authError={authError}
        authLoading={authLoading}
        onSubmit={handleAuthSubmit}
        labels={t}
      />
    );
  }

  const cartCount = cartItems.reduce((sum, i) => sum + i.quantity, 0);
  const surgeMultiplier =
    routeEstimate?.breakdown?.surgeMultiplier ?? activeZone?.surgeMultiplier ?? 1;
  const surgedDeliveryFee = routeEstimate?.breakdown
    ? routeEstimate.breakdown.deliveryFeeEgp
    : Math.round(cartDeliveryFee * surgeMultiplier);
  const effectiveTotal = Math.max(
    0,
    cartSubtotal + surgedDeliveryFee + tipAmount - (appliedPromo?.discountAmount ?? 0)
  );

  const handleSubmitTopUpRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const amt = Number(topupForm.amount);
    if (!amt || amt <= 0) {
      showToast(lang === 'ar' ? 'أدخل مبلغ شحن صحيح' : 'Enter a valid amount');
      return;
    }
    if (!topupForm.referenceCode.trim() || !topupForm.senderInfo.trim()) {
      showToast(
        lang === 'ar'
          ? 'أدخل رقم المرجع ورقم/اسم المحوِّل لتأكيد التحويل'
          : 'Enter transfer reference & sender account'
      );
      return;
    }
    setWalletBusy(true);
    try {
      const res = await apiRequest<{ request: WalletTopUpRequest }>(
        '/api/wallet/topup-request',
        {
          method: 'POST',
          body: JSON.stringify({
            amount: amt,
            method: topupForm.method,
            referenceCode: topupForm.referenceCode.trim(),
            senderInfo: topupForm.senderInfo.trim(),
          }),
        },
        token
      );
      setTopupRequests((prev) => [res.request, ...prev]);
      setTopupForm((f) => ({ ...f, amount: '', referenceCode: '' }));
      showToast(
        lang === 'ar'
          ? 'تم إرسال طلب الشحن للإدارة وسيُضاف الرصيد فور مراجعة التحويل ✅'
          : 'Top-up verification request sent! Balance will credit after approval ✅'
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setWalletBusy(false);
    }
  };

  const handleRedeemPoints = async () => {
    if (!token || !wallet) return;
    const redeemable = Math.floor(wallet.loyaltyPoints / 100) * 100;
    if (redeemable < 100) return;
    setWalletBusy(true);
    try {
      const res = await apiRequest<{ wallet: WalletSummary; creditedEgp: number }>(
        '/api/wallet/redeem',
        { method: 'POST', body: JSON.stringify({ points: redeemable }) },
        token
      );
      setWallet(res.wallet);
      showToast(
        lang === 'ar'
          ? `تم استبدال ${redeemable} نقطة بمبلغ ${res.creditedEgp} ج.م ✨`
          : `Redeemed ${redeemable} pts for ${res.creditedEgp} EGP!`
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setWalletBusy(false);
    }
  };

  const handleMarkNotificationsRead = async () => {
    if (!token) return;
    setUnreadNotifs(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    apiRequest('/api/notifications/read-all', { method: 'POST' }, token).catch(() => {});
  };

  // Fetch live actual road route from moving driver to current destination (Store or Customer)
  useEffect(() => {
    if (!token || !trackedOrder || !trackedOrder.driverId) {
      return;
    }
    if (!['assigned', 'accepted', 'preparing', 'picked_up', 'on_the_way'].includes(trackedOrder.status)) {
      return;
    }
    const livePos = liveDriverPos[trackedOrder.driverId];
    const dLat = livePos?.lat ?? trackedOrder.driverLat;
    const dLng = livePos?.lng ?? trackedOrder.driverLng;
    if (dLat == null || dLng == null) return;

    const goingToStore = ['assigned', 'accepted', 'preparing'].includes(trackedOrder.status);
    const toLat = goingToStore
      ? trackedOrder.storeLat ?? trackedOrder.deliveryLat
      : trackedOrder.deliveryLat;
    const toLng = goingToStore
      ? trackedOrder.storeLng ?? trackedOrder.deliveryLng
      : trackedOrder.deliveryLng;

    const reqKey = `${trackedOrder.id}:${goingToStore ? 'store' : 'customer'}:${dLat.toFixed(3)},${dLng.toFixed(3)}->${toLat.toFixed(4)},${toLng.toFixed(4)}`;
    if (lastRouteKeyRef.current === reqKey) return;
    lastRouteKeyRef.current = reqKey;

    let cancelled = false;
    apiRequest<{ route: RouteDistanceResult }>(
      `/api/geo/route?fromLat=${dLat}&fromLng=${dLng}&toLat=${toLat}&toLng=${toLng}`,
      {},
      token
    )
      .then((res) => {
        if (!cancelled) {
          setLiveDriverRoute({
            orderId: trackedOrder.id,
            target: goingToStore ? 'store' : 'customer',
            route: res.route,
          });
        }
      })
      .catch(() => {
        // ignore transient errors; fallback polyline stays visible
      });

    return () => {
      cancelled = true;
    };
  }, [
    token,
    trackedOrder?.id,
    trackedOrder?.status,
    trackedOrder?.driverId,
    trackedOrder?.driverLat,
    trackedOrder?.driverLng,
    trackedOrder?.storeLat,
    trackedOrder?.storeLng,
    trackedOrder?.deliveryLat,
    trackedOrder?.deliveryLng,
    liveDriverPos,
  ]);

  // Tracking Map Markers & Multi-Leg Actual Road Polylines
  const trackingMarkers: MapMarker[] = [];
  const trackingLine: Array<[number, number]> = [];
  const trackingPolylines: MapPolylineSegment[] = [];
  let liveDriverDistKm: number | null = null;
  let liveDriverEtaMin: number | null = null;
  let liveRouteSourceLabel: string | null = null;

  if (trackedOrder) {
    if (trackedOrder.storeLat != null && trackedOrder.storeLng != null) {
      trackingMarkers.push({
        id: 'store',
        lat: trackedOrder.storeLat,
        lng: trackedOrder.storeLng,
        label:
          lang === 'ar'
            ? trackedOrder.storeNameAr ?? 'المتجر'
            : trackedOrder.storeNameEn ?? 'Store',
        emoji: '🏪',
        color: '#2563EB',
      });
      trackingLine.push([trackedOrder.storeLat, trackedOrder.storeLng]);
    }
    trackingMarkers.push({
      id: 'customer',
      lat: trackedOrder.deliveryLat,
      lng: trackedOrder.deliveryLng,
      label: lang === 'ar' ? 'موقعك' : 'Your Location',
      emoji: '📍',
      color: '#EA580C',
    });
    trackingLine.push([trackedOrder.deliveryLat, trackedOrder.deliveryLng]);

    if (trackedOrder.routeGeometry && trackedOrder.routeGeometry.length >= 2) {
      trackingLine.splice(0, trackingLine.length, ...trackedOrder.routeGeometry);
    }

    const activeRoute =
      liveDriverRoute.orderId === trackedOrder.id ? liveDriverRoute.route : null;
    const isBeforePickup = ['assigned', 'accepted', 'preparing'].includes(
      trackedOrder.status
    );
    const isEnRouteToCustomer = ['picked_up', 'on_the_way'].includes(
      trackedOrder.status
    );

    if (trackedOrder.driverId) {
      const livePos = liveDriverPos[trackedOrder.driverId];
      const dLat = livePos?.lat ?? trackedOrder.driverLat;
      const dLng = livePos?.lng ?? trackedOrder.driverLng;
      if (dLat != null && dLng != null) {
        liveDriverDistKm =
          activeRoute?.distanceKm ??
          haversineDistanceKm(
            { lat: dLat, lng: dLng },
            { lat: trackedOrder.deliveryLat, lng: trackedOrder.deliveryLng }
          );
        liveDriverEtaMin = activeRoute?.durationMinutes ?? trackedOrder.etaMinutes;
        liveRouteSourceLabel =
          activeRoute?.source === 'google_routes'
            ? 'Google Traffic-Aware'
            : activeRoute?.source === 'osrm'
            ? lang === 'ar'
              ? 'مسار فعلي أسرع'
              : 'Fastest Road Route'
            : null;

        trackingMarkers.push({
          id: 'driver',
          lat: dLat,
          lng: dLng,
          label: trackedOrder.driverName ?? 'Driver',
          emoji: trackedOrder.driverVehicle
            ? VEHICLE_LABELS[trackedOrder.driverVehicle].emoji
            : '🛵',
          color: '#059669',
          pulse: !['delivered', 'cancelled'].includes(trackedOrder.status),
        });

        if (isBeforePickup) {
          if (activeRoute?.geometry && activeRoute.geometry.length >= 2) {
            trackingPolylines.push({
              coords: activeRoute.geometry,
              color: '#059669',
              weight: 5,
            });
          } else if (trackedOrder.storeLat != null && trackedOrder.storeLng != null) {
            trackingPolylines.push({
              coords: [
                [dLat, dLng],
                [trackedOrder.storeLat, trackedOrder.storeLng],
              ],
              color: '#059669',
              weight: 4,
              dashArray: '6 6',
            });
          }
          if (trackingLine.length >= 2) {
            trackingPolylines.push({
              coords: trackingLine,
              color: '#6366F1',
              weight: 3.5,
              dashArray: '8 6',
              opacity: 0.75,
            });
          }
        } else if (isEnRouteToCustomer) {
          if (activeRoute?.geometry && activeRoute.geometry.length >= 2) {
            trackingPolylines.push({
              coords: activeRoute.geometry,
              color: '#059669',
              weight: 5,
            });
          } else if (trackingLine.length >= 2) {
            trackingPolylines.push({
              coords: trackingLine,
              color: '#059669',
              weight: 5,
            });
          }
        }
      }
    }

    if (trackingPolylines.length === 0 && trackingLine.length >= 2) {
      trackingPolylines.push({
        coords: trackingLine,
        color: '#0F766E',
        weight: 4,
        dashArray: '8 6',
      });
    }
  }

  const addressSummaryLine = [
    gps.address,
    gps.building ? `${lang === 'ar' ? 'عمارة' : 'Bldg'} ${gps.building}` : '',
    gps.floor ? `${lang === 'ar' ? 'دور' : 'Fl'} ${gps.floor}` : '',
    gps.apartment ? `${lang === 'ar' ? 'شقة' : 'Apt'} ${gps.apartment}` : '',
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <div className="min-h-screen carto-bg-mesh pb-28 md:pb-12">
      {/* Toast */}
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] bg-[#111834]/95 backdrop-blur-md text-white px-5 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold flex items-center gap-2 border border-violet-400/30 animate-carto-pop max-w-[92vw]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">{toast}</span>
        </div>
      )}

      {/* Pro 3D Glass Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-xl border-b border-violet-100/80 shadow-[0_8px_24px_-12px_rgba(17,24,52,0.16)]">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2.5 space-y-2 md:space-y-0 md:flex md:items-center md:justify-between md:gap-3">
          {/* Top Row: Brand + Quick Actions */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-[#111834] to-violet-700 p-0.5 shadow-md shrink-0">
                <img
                  src={`${import.meta.env.BASE_URL}logo.webp`}
                  alt="Carto"
                  className="w-full h-full rounded-[14px] bg-white p-0.5 object-contain"
                />
              </div>
              <div className="md:hidden min-w-0">
                <div className="font-extrabold text-sm text-[#111834] leading-tight">
                  Carto <span className="text-violet-600">كارتو</span>
                </div>
                <div className="text-[10px] font-bold text-emerald-600 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                  <span>
                    {onlineDriversCount}{' '}
                    {lang === 'ar' ? 'كابتن قريب' : 'live riders'}
                  </span>
                </div>
              </div>

              {/* Desktop Location Trigger */}
              <button
                onClick={() => setGpsModalOpen(true)}
                className="hidden md:block text-start min-w-0 hover:bg-slate-100 rounded-2xl px-2.5 py-1.5 transition group"
              >
                <div className="text-[11px] text-teal-700 font-bold flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 animate-bounce" style={{ animationDuration: '2.6s' }} />
                  <span>
                    {t.currentLocation} ({gps.label || (lang === 'ar' ? 'موقعي' : 'Pin')})
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold ${
                      gpsMode === 'live'
                        ? 'bg-emerald-100 text-emerald-800'
                        : gpsMode === 'manual'
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {gpsMode === 'live'
                      ? lang === 'ar'
                        ? 'GPS تلقائي'
                        : 'Auto GPS'
                      : gpsMode === 'manual'
                      ? lang === 'ar'
                        ? 'محدد'
                        : 'Pinned'
                      : lang === 'ar'
                      ? 'آخر موقع'
                      : 'Saved'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 group-hover:translate-y-0.5 transition" />
                </div>
                <div className="text-sm font-extrabold text-slate-900 truncate max-w-md">
                  {addressSummaryLine}
                </div>
              </button>
            </div>

            {/* Mobile Right Actions (Compact, Never Overflowing) */}
            <div className="flex md:hidden items-center gap-1.5 shrink-0">
              <button
                onClick={() => setWalletModalOpen(true)}
                className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-violet-50 to-purple-50 text-violet-800 border border-violet-200 text-[11px] font-extrabold flex items-center gap-1 shadow-sm active:scale-95 transition"
              >
                <Wallet className="w-3.5 h-3.5 text-violet-600" />
                <span>{wallet ? `${wallet.balance}` : '...'}</span>
              </button>

              <div className="relative">
                <button
                  onClick={() => {
                    const next = !notifOpen;
                    setNotifOpen(next);
                    if (next && unreadNotifs > 0) handleMarkNotificationsRead();
                  }}
                  className="relative p-2 rounded-xl bg-slate-100 text-slate-700 active:scale-95 transition"
                  title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotifs > 0 && (
                    <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-violet-600 text-white text-[10px] font-extrabold flex items-center justify-center animate-bounce">
                      {unreadNotifs > 9 ? '9+' : unreadNotifs}
                    </span>
                  )}
                </button>
              </div>

              <InstallAppButton lang={lang} variant="header" />

              <button
                onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
                className="px-2 py-1.5 rounded-xl bg-slate-100 text-[11px] font-extrabold active:scale-95 transition"
              >
                {lang === 'ar' ? 'EN' : 'AR'}
              </button>
            </div>
          </div>

          {/* Mobile 2nd Row: Full-width Elevated 3D Address Selector */}
          <button
            onClick={() => setGpsModalOpen(true)}
            className="md:hidden w-full flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-slate-100/90 hover:bg-slate-200/70 border border-slate-200/90 shadow-inner transition active:scale-[0.99]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <MapPin className="w-3.5 h-3.5 animate-pulse" />
              </span>
              <div className="text-start min-w-0">
                <div className="text-[10px] text-teal-700 font-extrabold flex items-center gap-1">
                  <span>{gps.label || (lang === 'ar' ? 'توصيل إلى' : 'Deliver to')}</span>
                  <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 text-[9px]">
                    {gpsMode === 'live'
                      ? lang === 'ar'
                        ? 'GPS تلقائي'
                        : 'Auto GPS'
                      : gpsMode === 'manual'
                      ? lang === 'ar'
                        ? 'محدد'
                        : 'Pinned'
                      : lang === 'ar'
                      ? 'محفوظ'
                      : 'Saved'}
                  </span>
                </div>
                <div className="text-xs font-extrabold text-slate-900 truncate">
                  {addressSummaryLine}
                </div>
              </div>
            </div>
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          </button>

          {/* Desktop Quick Nav */}
          <div className="hidden md:flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
            {(
              [
                { id: 'home', label: t.tabHome },
                { id: 'ai', label: t.tabAI },
                { id: 'orders', label: t.tabOrders },
                { id: 'prefs', label: t.tabPrefs },
              ] as const
            ).map((navItem) => (
              <button
                key={navItem.id}
                onClick={() => setTab(navItem.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition ${
                  tab === navItem.id
                    ? 'bg-white text-teal-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {navItem.label}
              </button>
            ))}
          </div>

          <div className="hidden md:flex items-center gap-2 shrink-0">
            <button
              onClick={() => setWalletModalOpen(true)}
              className="px-2.5 py-2 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 text-xs font-extrabold flex items-center gap-1.5"
              title={lang === 'ar' ? 'محفظة ونقاط كارتو' : 'Carto Wallet & Points'}
            >
              <Wallet className="w-4 h-4 text-violet-600" />
              <span>{wallet ? `${wallet.balance} ${t.egp}` : '...'}</span>
            </button>

            <div className="relative">
              <button
                onClick={() => {
                  const next = !notifOpen;
                  setNotifOpen(next);
                  if (next && unreadNotifs > 0) handleMarkNotificationsRead();
                }}
                className="relative p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
              >
                <Bell className="w-4 h-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-violet-600 text-white text-[10px] font-extrabold flex items-center justify-center">
                    {unreadNotifs > 9 ? '9+' : unreadNotifs}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute end-0 mt-2 w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden">
                  <div className="px-4 py-3 bg-[#111834] text-white flex items-center justify-between text-xs font-extrabold">
                    <span>{lang === 'ar' ? 'مركز الإشعارات' : 'Notifications'}</span>
                    <button
                      onClick={() => setNotifOpen(false)}
                      className="text-slate-300 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-5 text-center text-xs text-slate-400">
                        {lang === 'ar' ? 'لا توجد إشعارات جديدة' : 'No notifications yet'}
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className="p-3 text-xs space-y-0.5 hover:bg-slate-50">
                          <div className="font-extrabold text-slate-900">
                            {lang === 'ar' ? n.titleAr : n.titleEn}
                          </div>
                          <div className="text-slate-600">
                            {lang === 'ar' ? n.bodyAr : n.bodyEn}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <InstallAppButton lang={lang} variant="header" />
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-[11px] font-extrabold border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              {onlineDriversCount}{' '}
              {lang === 'ar' ? 'كباتن قريبين' : 'riders online'}
            </span>
            <button
              onClick={() => setTab('cart')}
              className="relative px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm hover:bg-slate-800"
            >
              <ShoppingBag className="w-4 h-4 text-emerald-400" />
              <span>{t.tabCart}</span>
              {cartCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-orange-500 text-white text-[10px]">
                  {cartCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-extrabold"
            >
              {lang === 'ar' ? 'EN' : 'AR'}
            </button>
          </div>
        </div>

        {/* Mobile Notification Dropdown Drawer */}
        {notifOpen && (
          <div className="md:hidden mx-3 mb-2 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-carto-pop">
            <div className="px-4 py-2.5 bg-[#111834] text-white flex items-center justify-between text-xs font-extrabold">
              <span>{lang === 'ar' ? 'مركز الإشعارات' : 'Notifications'}</span>
              <button onClick={() => setNotifOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {notifications.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  {lang === 'ar' ? 'لا توجد إشعارات جديدة' : 'No notifications yet'}
                </div>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="p-3 text-xs space-y-0.5">
                    <div className="font-extrabold text-slate-900">
                      {lang === 'ar' ? n.titleAr : n.titleEn}
                    </div>
                    <div className="text-slate-600">
                      {lang === 'ar' ? n.bodyAr : n.bodyEn}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </header>

      {/* Persistent Active Order Live Status Banner */}
      {(() => {
        const activeBannerOrder = orders.find(
          (o) => !['delivered', 'cancelled'].includes(o.status)
        );
        if (!activeBannerOrder || tab === 'orders') return null;
        return (
          <div className="bg-slate-900 text-white border-b border-slate-800">
            <div className="max-w-6xl mx-auto px-4 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="font-extrabold truncate">
                  {lang === 'ar'
                    ? activeBannerOrder.storeNameAr
                    : activeBannerOrder.storeNameEn}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-extrabold shrink-0">
                  {lang === 'ar'
                    ? ORDER_STATUS_LABELS[activeBannerOrder.status].ar
                    : ORDER_STATUS_LABELS[activeBannerOrder.status].en}
                </span>
              </div>
              <button
                onClick={() => {
                  setSelectedOrderId(activeBannerOrder.id);
                  setTab('orders');
                }}
                className="px-3 py-1 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-extrabold shrink-0"
              >
                {lang === 'ar' ? 'تتبع الآن' : 'Track Live'}
              </button>
            </div>
          </div>
        );
      })()}

      <main className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-5 space-y-5 sm:space-y-6">
        {tab === 'home' && (
          <>
            {/* Interactive 3D Hero Carousel */}
            <MobileHeroSlider
              lang={lang}
              userName={user.name}
              onlineDriversCount={onlineDriversCount}
              walletBalance={wallet?.balance ?? 0}
              loyaltyPoints={wallet?.loyaltyPoints ?? 0}
              promos={promos}
              onOpenAI={() => setTab('ai')}
              onOpenWallet={() => setWalletModalOpen(true)}
              onCopyPromo={(code) => {
                setPromoInput(code);
                showToast(
                  lang === 'ar'
                    ? `تم نسخ الكود ${code} — استخدمه في السلة!`
                    : `Copied promo ${code} for checkout!`
                );
              }}
            />

            {/* Elevated 3D Search + Quick AI Bar */}
            <div className="carto-3d-card bg-white rounded-3xl p-2 sm:p-2.5 border border-slate-200/80 flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-violet-500 absolute top-1/2 -translate-y-1/2 start-3.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="w-full ps-10 pe-9 py-2.5 rounded-2xl bg-slate-50 text-slate-900 text-xs sm:text-sm font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/40 transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-700 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTab('ai')}
                className="carto-3d-pill shrink-0 px-3.5 sm:px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#111834] to-violet-700 text-white font-extrabold text-xs flex items-center gap-1.5"
              >
                <Bot className="w-4 h-4 text-teal-300 animate-bounce" style={{ animationDuration: '2.4s' }} />
                <span className="hidden sm:inline">{t.aiAssistantTitle}</span>
                <span className="sm:hidden">{lang === 'ar' ? 'الذكي' : 'AI'}</span>
              </button>
            </div>

            {/* 3D Animated Category Snap Carousel */}
            <div className="flex items-center gap-2.5 overflow-x-auto snap-x snap-mandatory pb-1.5 -mx-3 px-3 sm:mx-0 sm:px-0 no-scrollbar">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`snap-start px-3.5 py-2 rounded-2xl text-xs font-extrabold whitespace-nowrap border transition flex items-center gap-2 shrink-0 ${
                  selectedCategory === 'all'
                    ? 'carto-3d-pill bg-[#111834] text-white border-[#111834]'
                    : 'bg-white text-slate-700 border-slate-200 shadow-sm hover:bg-slate-100'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-xl flex items-center justify-center text-sm ${
                    selectedCategory === 'all'
                      ? 'bg-white/15 animate-carto-pop'
                      : 'bg-slate-100'
                  }`}
                >
                  ✨
                </span>
                <span>{t.allCategories}</span>
              </button>
              {(Object.keys(STORE_CATEGORY_LABELS) as StoreCategory[]).map((cat) => {
                const info = STORE_CATEGORY_LABELS[cat];
                const isSelected = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`snap-start px-3.5 py-2 rounded-2xl text-xs font-extrabold whitespace-nowrap border transition flex items-center gap-2 shrink-0 ${
                      isSelected
                        ? 'carto-3d-pill bg-gradient-to-r from-teal-600 to-emerald-600 text-white border-teal-600'
                        : 'bg-white text-slate-700 border-slate-200 shadow-sm hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-xl flex items-center justify-center text-sm ${
                        isSelected ? 'bg-white/20 animate-carto-pop' : 'bg-slate-100'
                      }`}
                    >
                      {info.emoji}
                    </span>
                    <span>{lang === 'ar' ? info.ar : info.en}</span>
                  </button>
                );
              })}
              <button
                onClick={() => setFavoritesOnly(!favoritesOnly)}
                className={`snap-start px-3.5 py-2 rounded-2xl text-xs font-extrabold whitespace-nowrap border transition flex items-center gap-1.5 shrink-0 ${
                  favoritesOnly
                    ? 'carto-3d-pill bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-slate-700 border-slate-200 shadow-sm hover:bg-slate-100'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-white animate-carto-pop' : ''}`} />
                {t.favoritesOnly}
              </button>
            </div>

            {/* AI Curated Products Horizontal 3D Swipe Carousel on Mobile / Grid on Desktop */}
            {recommendations.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-amber-500 animate-pulse" />
                    {t.aiForYou}
                  </h3>
                  <button
                    onClick={() => setTab('prefs')}
                    className="text-xs font-bold text-teal-700 hover:underline"
                  >
                    {lang === 'ar' ? 'تخصيص تفضيلاتك ←' : 'Tune preferences →'}
                  </button>
                </div>

                <div className="flex overflow-x-auto snap-x snap-mandatory gap-3.5 pb-3 -mx-3 px-3 no-scrollbar md:mx-0 md:px-0 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-4">
                  {recommendations.slice(0, 6).map((rec) => {
                    const liked = isFavorited('product', rec.product.id);
                    return (
                      <div
                        key={rec.product.id}
                        className="min-w-[76vw] sm:min-w-[290px] md:min-w-0 snap-center carto-3d-card bg-white rounded-3xl border border-slate-200/80 overflow-hidden flex flex-col"
                      >
                        <div className="relative h-36">
                          <SmartImage
                            src={rec.product.imageUrl}
                            alt={rec.product.nameEn}
                            emoji={rec.product.imageEmoji}
                            className="w-full h-full"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-transparent" />
                          <span className="absolute top-3 start-3 px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 text-[11px] font-extrabold shadow-md">
                            ✨ {rec.matchScore}% {t.matchPct}
                          </span>
                          <button
                            onClick={() => toggleFavorite('product', rec.product.id)}
                            className="absolute top-3 end-3 w-8 h-8 rounded-full bg-white/90 backdrop-blur flex items-center justify-center shadow active:scale-90 transition"
                          >
                            <Heart
                              className={`w-4 h-4 ${
                                liked ? 'fill-rose-500 text-rose-500 animate-carto-pop' : 'text-slate-600'
                              }`}
                            />
                          </button>
                          <div className="absolute bottom-2.5 start-3 text-white text-xs font-bold">
                            {lang === 'ar' ? rec.store.nameAr : rec.store.nameEn}
                          </div>
                        </div>

                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div>
                            <h4 className="font-extrabold text-sm text-slate-900">
                              {lang === 'ar' ? rec.product.nameAr : rec.product.nameEn}
                            </h4>
                            <p className="text-[11px] text-teal-700 font-semibold mt-1 line-clamp-2">
                              {lang === 'ar' ? rec.reasonAr : rec.reasonEn}
                            </p>
                          </div>
                          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                            <span className="font-extrabold text-base text-slate-900">
                              {rec.product.price}{' '}
                              <span className="text-xs font-semibold text-slate-500">
                                {t.egp}
                              </span>
                            </span>
                            <button
                              onClick={() => addProductToCart(rec.product, rec.store)}
                              className="carto-3d-pill px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold"
                            >
                              + {t.addToCart}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Nearby Stores 3D Cards Grid */}
            <section className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <h3 className="text-base sm:text-lg font-extrabold text-[#111834] flex items-center gap-2">
                  <span className="w-8 h-8 rounded-xl bg-teal-600/10 text-teal-700 flex items-center justify-center">
                    <StoreIcon className="w-4 h-4" />
                  </span>
                  <span>
                    {t.nearbyStores} ({visibleStores.length})
                  </span>
                </h3>

                {/* Sort Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 shrink-0 me-0.5">
                    <ArrowUpDown className="w-3.5 h-3.5" />
                  </span>
                  {(
                    [
                      { id: 'nearest', ar: 'الأقرب', en: 'Nearest' },
                      { id: 'fastest', ar: 'الأسرع', en: 'Fastest' },
                      { id: 'rating', ar: 'الأعلى تقييماً', en: 'Top Rated' },
                      { id: 'fee', ar: 'أقل توصيل', en: 'Lowest Fee' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStoreSort(opt.id)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold transition shrink-0 border ${
                        storeSort === opt.id
                          ? 'bg-[#111834] text-white border-[#111834] shadow-sm'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {lang === 'ar' ? opt.ar : opt.en}
                    </button>
                  ))}
                </div>
              </div>

              {catalogLoading && stores.length === 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      className="bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-sm"
                    >
                      <div className="h-44 carto-skeleton" />
                      <div className="p-4 space-y-3">
                        <div className="h-4 w-2/3 rounded-lg carto-skeleton" />
                        <div className="h-3 w-full rounded-lg carto-skeleton" />
                        <div className="flex gap-2 pt-2">
                          <div className="h-6 w-16 rounded-lg carto-skeleton" />
                          <div className="h-6 w-16 rounded-lg carto-skeleton" />
                          <div className="h-6 w-16 rounded-lg carto-skeleton" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleStores.length === 0 ? (
                <div className="carto-3d-card bg-white rounded-3xl border border-slate-200/90 p-10 text-center space-y-3">
                  <div className="w-16 h-16 rounded-3xl bg-violet-50 text-3xl flex items-center justify-center mx-auto border border-violet-100">
                    🏪
                  </div>
                  <h4 className="font-extrabold text-base text-slate-900">
                    {lang === 'ar'
                      ? 'لم نعثر على متاجر مطابقة'
                      : 'No matching stores found'}
                  </h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {lang === 'ar'
                      ? 'جرّب تغيير كلمة البحث أو إظهار جميع الفئات المتاحة حول موقعك.'
                      : 'Try clearing your search or showing all available store categories.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('all');
                      setFavoritesOnly(false);
                    }}
                    className="carto-3d-pill px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#111834] to-violet-700 text-white text-xs font-extrabold"
                  >
                    {lang === 'ar' ? 'عرض جميع المتاجر' : 'Show All Stores'}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {visibleStores.map((s) => {
                    const liked = isFavorited('store', s.id);
                    return (
                      <div
                        key={s.id}
                        onClick={() => openStore(s.id)}
                        className="cursor-pointer group carto-3d-card bg-white rounded-[28px] border border-slate-200/85 overflow-hidden hover:border-violet-400 flex flex-col"
                      >
                        <div className="relative h-44 overflow-hidden bg-[#111834]">
                          <SmartImage
                            src={s.coverUrl}
                            alt={s.nameEn}
                            emoji={s.imageEmoji}
                            className="w-full h-full opacity-80 group-hover:scale-105 transition duration-500"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#0D132B]/90 via-[#111834]/35 to-black/15" />

                          {/* Top Badges + Favorite */}
                          <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold backdrop-blur-md border flex items-center gap-1 shadow-sm ${
                                  s.isOpen
                                    ? 'bg-emerald-500/90 text-white border-emerald-300/50'
                                    : 'bg-rose-500/90 text-white border-rose-300/50'
                                }`}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                                {s.isOpen
                                  ? lang === 'ar'
                                    ? 'مفتوح'
                                    : 'Open'
                                  : lang === 'ar'
                                  ? 'مغلق'
                                  : 'Closed'}
                              </span>
                              {(s.badgeAr || s.badgeEn) && (
                                <span className="px-2.5 py-1 rounded-full bg-white/95 text-[#111834] text-[10px] font-extrabold shadow-md truncate">
                                  {lang === 'ar' ? s.badgeAr : s.badgeEn}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleFavorite('store', s.id);
                              }}
                              aria-label="Favorite store"
                              className="w-8 h-8 rounded-full bg-white/90 hover:bg-white backdrop-blur flex items-center justify-center shadow-md active:scale-90 transition shrink-0"
                            >
                              <Heart
                                className={`w-4 h-4 ${
                                  liked
                                    ? 'fill-rose-500 text-rose-500 animate-carto-pop'
                                    : 'text-slate-600'
                                }`}
                              />
                            </button>
                          </div>

                          {/* Brand Emblem + Store Title */}
                          <div className="absolute bottom-3 inset-x-3 flex items-end gap-2.5 text-white">
                            <div className="w-12 h-12 rounded-2xl bg-white p-0.5 shadow-xl border border-white/80 shrink-0 overflow-hidden">
                              <SmartImage
                                src={s.coverUrl}
                                alt={s.nameEn}
                                emoji={s.imageEmoji}
                                fit="contain"
                                className="w-full h-full rounded-[14px]"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h4 className="font-extrabold text-base truncate leading-tight">
                                {lang === 'ar' ? s.nameAr : s.nameEn}
                              </h4>
                              <p className="text-[11px] text-slate-200 truncate flex items-center gap-1 mt-0.5">
                                <MapPin className="w-3 h-3 text-teal-300 shrink-0" />
                                <span className="truncate">
                                  {lang === 'ar' ? s.addressAr : s.addressEn}
                                </span>
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                          <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                            {lang === 'ar' ? s.descriptionAr : s.descriptionEn}
                          </p>

                          <div className="space-y-2.5 pt-2 border-t border-slate-100">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200/70">
                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                {s.rating}{' '}
                                <span className="text-[10px] text-amber-600/80">
                                  ({s.reviewCount})
                                </span>
                              </span>

                              <div className="flex items-center gap-1.5 text-[11px]">
                                {s.distanceKm != null && (
                                  <span className="bg-teal-50 text-teal-700 px-2 py-0.5 rounded-lg border border-teal-100">
                                    📍 {s.distanceKm} {t.km}
                                  </span>
                                )}
                                {s.etaMinutes != null && (
                                  <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-lg">
                                    ⏱️ {s.etaMinutes} {t.min}
                                  </span>
                                )}
                                {s.estimatedDeliveryFee != null && (
                                  <span className="bg-violet-50 text-violet-700 px-2 py-0.5 rounded-lg border border-violet-100">
                                    🛵 {s.estimatedDeliveryFee} {t.egp}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[11px] font-extrabold text-violet-700 group-hover:text-teal-700 transition">
                              <span>
                                {lang === 'ar' ? 'عرض المنيو والطلب' : 'Browse Menu & Order'}
                              </span>
                              <span className="px-2.5 py-1 rounded-xl bg-slate-100 group-hover:bg-[#111834] group-hover:text-white transition">
                                {lang === 'ar' ? 'فتح ←' : 'Open →'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {tab === 'ai' && (
          <section className="max-w-3xl mx-auto space-y-4">
            <div className="bg-gradient-to-r from-slate-900 to-teal-900 text-white rounded-3xl p-5 shadow-lg space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center">
                  <Bot className="w-6 h-6 text-emerald-300" />
                </div>
                <div>
                  <h2 className="font-extrabold text-lg">{t.aiAssistantTitle}</h2>
                  <p className="text-xs text-teal-100">
                    {lang === 'ar'
                      ? 'يفهم طلبك بالعربية أو الإنجليزية ويرشح أفضل باقة قريبة تناسب تفضيلاتك'
                      : 'Understands Arabic/English and builds smart bundles near your GPS'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {(lang === 'ar'
                  ? [
                      'عشاء صحي وسريع',
                      'أقرب صيدلية فيها مسكن للصداع',
                      'مقاضي فطار للبيت',
                      'قهوة مثلجة وحلو بسعر اقتصادي',
                    ]
                  : [
                      'Healthy fast dinner',
                      'Nearest pharmacy headache medicine',
                      'Daily breakfast groceries',
                      'Iced coffee budget friendly',
                    ]
                ).map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => handleSendAI(prompt)}
                    className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition"
                  >
                    ✨ {prompt}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {aiMessages.length === 0 && (
                <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-slate-400 text-sm">
                  {lang === 'ar'
                    ? 'اكتب طلبك بالأسفل وسيتولى الذكاء الاصطناعي تجهيز اختياراتك'
                    : 'Type what you need below and Carto AI will curate options for you'}
                </div>
              )}

              {aiMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${
                    msg.sender === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-3xl p-4 shadow-sm space-y-3 ${
                      msg.sender === 'user'
                        ? 'bg-teal-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-800'
                    }`}
                  >
                    <p className="text-sm leading-relaxed">{msg.text}</p>

                    {msg.response && msg.response.suggestedProducts.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {msg.response.suggestedProducts.map((rec) => (
                          <div
                            key={rec.product.id}
                            className="flex items-center justify-between gap-3 bg-slate-50 rounded-2xl p-2.5 border border-slate-200"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <SmartImage
                                src={rec.product.imageUrl}
                                alt={rec.product.nameEn}
                                emoji={rec.product.imageEmoji}
                                className="w-12 h-12 rounded-xl shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-slate-900 truncate">
                                  {lang === 'ar' ? rec.product.nameAr : rec.product.nameEn}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {lang === 'ar' ? rec.store.nameAr : rec.store.nameEn} •{' '}
                                  {rec.product.price} {t.egp} ({rec.matchScore}%)
                                </div>
                              </div>
                            </div>
                            <button
                              onClick={() => addProductToCart(rec.product, rec.store)}
                              className="px-3 py-1.5 rounded-xl bg-teal-600 text-white text-xs font-bold shrink-0"
                            >
                              +
                            </button>
                          </div>
                        ))}

                        {msg.response.quickCartBundle && (
                          <button
                            onClick={() => handleApplySmartBundle(msg.response!)}
                            className="w-full py-3 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow"
                          >
                            <ShoppingBag className="w-4 h-4" />
                            {t.addBundle} ({msg.response.quickCartBundle.bundleTotal}{' '}
                            {t.egp})
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendAI();
              }}
              className="flex items-center gap-2 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-sm"
            >
              <input
                type="text"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder={t.aiPlaceholder}
                className="flex-1 px-3 py-2 text-sm focus:outline-none"
              />
              <button
                type="submit"
                disabled={aiSending}
                className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                {t.send}
              </button>
            </form>
          </section>
        )}

        {tab === 'cart' && (
          <section className="max-w-3xl mx-auto space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">{t.cartTitle}</h2>
            {cartItems.length === 0 || !cartStore ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3">
                <div className="text-5xl">🛒</div>
                <p className="text-slate-500 font-bold">{t.cartEmpty}</p>
                <button
                  onClick={() => setTab('home')}
                  className="px-6 py-2.5 rounded-2xl bg-teal-600 text-white text-sm font-extrabold"
                >
                  {t.tabHome}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Delivery Address Card */}
                <div className="bg-white rounded-3xl border border-slate-200 p-4 flex items-start justify-between gap-3 shadow-sm">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-teal-700">
                        {t.currentLocation} ({gps.label || (lang === 'ar' ? 'العنوان' : 'Pin')})
                      </div>
                      <div className="font-extrabold text-sm text-slate-900">
                        {addressSummaryLine}
                      </div>
                      {gps.landmark && (
                        <div className="text-xs text-slate-500 mt-0.5">
                          {gps.landmark}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => setGpsModalOpen(true)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold shrink-0"
                  >
                    {lang === 'ar' ? 'تعديل' : 'Edit'}
                  </button>
                </div>

                {/* Store + Cart Items */}
                <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
                  <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">{cartStore.imageEmoji}</span>
                      <div>
                        <div className="font-extrabold text-sm">
                          {lang === 'ar' ? cartStore.nameAr : cartStore.nameEn}
                        </div>
                        <div className="text-xs text-slate-500">
                          📍 {cartDistanceKm} {t.km}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setCartItems([]);
                        setCartStore(null);
                        setAppliedPromo(null);
                      }}
                      className="text-rose-500 hover:text-rose-600 p-2"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {cartItems.map((entry) => (
                      <div
                        key={entry.product.id}
                        className="p-4 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <SmartImage
                            src={entry.product.imageUrl}
                            alt={entry.product.nameEn}
                            emoji={entry.product.imageEmoji}
                            className="w-12 h-12 rounded-xl shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-sm truncate">
                              {lang === 'ar'
                                ? entry.product.nameAr
                                : entry.product.nameEn}
                            </div>
                            <div className="text-xs text-slate-500">
                              {entry.product.price} {t.egp}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => updateCartQty(entry.product.id, -1)}
                            className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-extrabold text-sm w-6 text-center">
                            {entry.quantity}
                          </span>
                          <button
                            onClick={() => updateCartQty(entry.product.id, 1)}
                            className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Promo Code Box */}
                <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-2.5 shadow-sm">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder={t.promoPlaceholder}
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold uppercase focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleValidatePromo()}
                      className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold"
                    >
                      {t.applyPromo}
                    </button>
                  </div>
                  {promoError && (
                    <div className="text-xs text-rose-600 font-bold">{promoError}</div>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {promos.map((p) => (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() => handleValidatePromo(p.code)}
                        className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold"
                      >
                        🏷️ {p.code}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Payment, Tipping, Schedule & Notes */}
                <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3.5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-extrabold text-slate-700">
                      {t.paymentMethod}
                    </div>
                    {activeZone && surgeMultiplier > 1 && (
                      <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold flex items-center gap-1">
                        <Zap className="w-3 h-3" />
                        {lang === 'ar' ? activeZone.nameAr : activeZone.nameEn} (
                        {surgeMultiplier}x)
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { id: 'cash', label: `💵 ${t.cash}` },
                        { id: 'instapay', label: `⚡ InstaPay` },
                        { id: 'card', label: `💳 ${t.card}` },
                        {
                          id: 'wallet',
                          label: `💜 ${lang === 'ar' ? 'المحفظة' : 'Wallet'} (${wallet?.balance ?? 0})`,
                        },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id)}
                        className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition ${
                          paymentMethod === m.id
                            ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {paymentMethod === 'instapay' && (
                    <div className="space-y-2.5 pt-1">
                      <InstaPayPayCard
                        lang={lang}
                        config={paymentConfig}
                        amount={effectiveTotal}
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-purple-50 p-3 rounded-2xl border border-purple-200">
                        <input
                          type="text"
                          placeholder={
                            lang === 'ar'
                              ? 'رقم مرجع التحويل (لو حولت الآن - أو بعد الطلب)'
                              : 'InstaPay Ref Code (optional now)'
                          }
                          value={checkoutInstaPayRef}
                          onChange={(e) => setCheckoutInstaPayRef(e.target.value)}
                          className="px-3 py-2 rounded-xl border border-purple-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                        <input
                          type="text"
                          placeholder={
                            lang === 'ar'
                              ? 'حسابك المرسل منه (مثال: name@instapay)'
                              : 'Sender IPA / Phone (optional)'
                          }
                          value={checkoutInstaPaySender}
                          onChange={(e) => setCheckoutInstaPaySender(e.target.value)}
                          className="px-3 py-2 rounded-xl border border-purple-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                      </div>
                    </div>
                  )}

                  {/* Driver Tipping */}
                  <div className="space-y-1.5 pt-1 border-t border-slate-100">
                    <div className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                      <Gift className="w-3.5 h-3.5 text-violet-600" />
                      {lang === 'ar'
                        ? 'إكرامية اختيارية للكابتن (تذهب 100% للدليفري)'
                        : 'Optional Driver Tip (100% goes to rider)'}
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {[0, 10, 20, 30].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setTipAmount(amt)}
                          className={`py-2 rounded-xl text-xs font-extrabold border ${
                            tipAmount === amt
                              ? 'bg-[#111834] text-white border-[#111834]'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {amt === 0
                            ? lang === 'ar'
                              ? 'بدون'
                              : 'None'
                            : `+${amt} ${t.egp}`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Scheduled Order Option */}
                  <div className="space-y-2 pt-1 border-t border-slate-100">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setScheduleMode('now')}
                        className={`py-2 rounded-xl text-xs font-extrabold border ${
                          scheduleMode === 'now'
                            ? 'bg-violet-50 text-violet-800 border-violet-300'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        ⚡ {lang === 'ar' ? 'توصيل فوري الآن' : 'Deliver Now'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setScheduleMode('later')}
                        className={`py-2 rounded-xl text-xs font-extrabold border ${
                          scheduleMode === 'later'
                            ? 'bg-violet-50 text-violet-800 border-violet-300'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        🗓️ {lang === 'ar' ? 'جدولة لوقت لاحق' : 'Schedule Later'}
                      </button>
                    </div>
                    {scheduleMode === 'later' && (
                      <input
                        type="datetime-local"
                        value={scheduledFor}
                        onChange={(e) => setScheduledFor(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-xl border border-violet-200 text-xs font-bold"
                      />
                    )}
                  </div>

                  <input
                    type="text"
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder={t.notesPlaceholder}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>

                {/* Live Nearest-Driver Radar Preview */}
                <div className="bg-slate-900 text-white rounded-3xl p-4 space-y-2.5 shadow-md">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-emerald-400 flex items-center gap-1.5">
                      <Radar className="w-4 h-4 animate-pulse" />
                      {lang === 'ar'
                        ? 'رادار أقرب دليفري متاح الآن'
                        : 'Live Nearest-Driver Radar'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {nearestCandidates.length}{' '}
                      {lang === 'ar' ? 'سائق متاح' : 'available'}
                    </span>
                  </div>
                  {nearestCandidates.length === 0 ? (
                    <div className="text-xs text-slate-300">
                      {lang === 'ar'
                        ? 'لا يوجد سائق متاح حالياً — سيتم وضع الطلب في قائمة الانتظار'
                        : 'No free rider right now — order will queue for next available rider'}
                    </div>
                  ) : (
                    <>
                      <div className="bg-white/10 rounded-2xl p-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center text-lg shrink-0">
                            {VEHICLE_LABELS[nearestCandidates[0].vehicleType].emoji}
                          </div>
                          <div className="min-w-0">
                            <div className="font-extrabold text-xs truncate">
                              #1 {nearestCandidates[0].name} • ⭐{' '}
                              {nearestCandidates[0].rating}
                            </div>
                            <div className="text-[11px] text-emerald-300">
                              {nearestCandidates[0].distanceToStoreKm} {t.km}{' '}
                              {lang === 'ar' ? 'للمتجر' : 'to store'} •{' '}
                              {nearestCandidates[0].distanceToCustomerKm} {t.km}{' '}
                              {lang === 'ar' ? 'منك' : 'from you'}
                            </div>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-500/20 text-emerald-300 text-[11px] font-extrabold shrink-0">
                          ~{nearestCandidates[0].etaMinutes} {t.min}
                        </span>
                      </div>
                      {nearestCandidates.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                          {nearestCandidates.slice(1, 3).map((c, idx) => (
                            <span
                              key={c.driverId}
                              className="px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 text-[10px] text-slate-300"
                            >
                              #{idx + 2} {c.name} ({c.distanceToStoreKm} {t.km})
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Totals */}
                <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-2 text-sm shadow-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>{t.subtotal}</span>
                    <span>
                      {cartSubtotal} {t.egp}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <div>
                      <span>
                        {t.deliveryFee}
                        {surgeMultiplier > 1 ? ` (⚡ ${surgeMultiplier}x)` : ''}
                      </span>
                      {routeEstimate && (
                        <div className="text-[10px] text-teal-700 font-bold">
                          🛣️ {routeEstimate.route.distanceKm} {t.km}{' '}
                          {lang === 'ar' ? 'مسار فعلي' : 'road route'} • ~
                          {routeEstimate.route.durationMinutes} {t.min}
                        </div>
                      )}
                    </div>
                    <span>
                      {surgedDeliveryFee} {t.egp}
                    </span>
                  </div>
                  {tipAmount > 0 && (
                    <div className="flex justify-between text-violet-700 font-bold">
                      <span>{lang === 'ar' ? 'إكرامية الكابتن' : 'Driver Tip'}</span>
                      <span>
                        +{tipAmount} {t.egp}
                      </span>
                    </div>
                  )}
                  {appliedPromo && (
                    <div className="flex justify-between text-emerald-700 font-bold">
                      <span>
                        {t.discount} ({appliedPromo.code})
                      </span>
                      <span>
                        -{appliedPromo.discountAmount} {t.egp}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between font-extrabold text-lg text-slate-900 pt-2 border-t border-slate-100">
                    <span>{t.total}</span>
                    <span>
                      {effectiveTotal} {t.egp}
                    </span>
                  </div>
                </div>

                <button
                  onClick={handlePlaceOrder}
                  disabled={placingOrder}
                  className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#111834] to-violet-600 hover:from-[#1E1B4B] hover:to-violet-700 text-white font-extrabold shadow-xl flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Navigation className="w-4 h-4" />
                  {t.placeOrder}
                </button>
              </div>
            )}
          </section>
        )}

        {tab === 'orders' && (
          <section className="space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">{t.ordersTitle}</h2>
            {orders.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-slate-500">
                {t.noOrders}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Active Order Live Tracker */}
                {trackedOrder && (
                  <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-slate-400">
                          {trackedOrder.id}
                        </span>
                        <h3 className="font-extrabold text-lg text-slate-900">
                          {lang === 'ar'
                            ? trackedOrder.storeNameAr
                            : trackedOrder.storeNameEn}
                        </h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                            socketConnected
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {socketConnected
                            ? lang === 'ar'
                              ? '🟢 تحديث مباشر'
                              : '🟢 Live Sync'
                            : lang === 'ar'
                            ? '🟡 مزامنة تلقائية'
                            : '🟡 Auto Sync'}
                        </span>
                        <span className="px-3 py-1 rounded-full bg-teal-50 text-teal-800 text-xs font-extrabold">
                          {lang === 'ar'
                            ? ORDER_STATUS_LABELS[trackedOrder.status].ar
                            : ORDER_STATUS_LABELS[trackedOrder.status].en}
                        </span>
                        <button
                          onClick={refreshOrders}
                          title={lang === 'ar' ? 'تحديث الحالة الآن' : 'Refresh status'}
                          className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleReorder(trackedOrder)}
                          className="px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {t.reorder}
                        </button>
                      </div>
                    </div>

                    {/* InstaPay Order Payment Status / Confirmation Card */}
                    {trackedOrder.paymentMethod === 'instapay' && (
                      <div className="space-y-3">
                        {trackedOrder.paymentStatus === 'paid' ? (
                          <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold flex items-center justify-between">
                            <span>
                              {lang === 'ar'
                                ? '✅ تم تأكيد دفع الطلب عبر InstaPay'
                                : '✅ Order Paid & Confirmed via InstaPay'}
                            </span>
                            {trackedOrder.paymentReference && (
                              <span className="font-mono text-[11px]">
                                {trackedOrder.paymentReference}
                              </span>
                            )}
                          </div>
                        ) : trackedOrder.paymentStatus === 'pending_verification' ? (
                          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center justify-between gap-2">
                            <span>
                              {lang === 'ar'
                                ? '⏳ تم استلام مرجع تحويل إنستا باي وجاري التأكيد'
                                : '⏳ InstaPay transfer reference submitted, awaiting confirmation'}
                            </span>
                            {trackedOrder.paymentReference && (
                              <span className="font-mono font-extrabold">
                                {trackedOrder.paymentReference}
                              </span>
                            )}
                          </div>
                        ) : trackedOrder.paymentStatus === 'refunded' ? (
                          <div className="p-3 rounded-2xl bg-sky-50 border border-sky-200 text-sky-800 text-xs font-bold">
                            {lang === 'ar'
                              ? '💸 تم استرداد مبلغ الطلب لمحفظتك في كارتو'
                              : '💸 Payment refunded to your Carto Wallet'}
                          </div>
                        ) : (
                          trackedOrder.status !== 'cancelled' && (
                            <div className="space-y-2.5">
                              <InstaPayPayCard
                                lang={lang}
                                config={paymentConfig}
                                amount={trackedOrder.total}
                                orderId={trackedOrder.id}
                              />
                              <div className="flex flex-col sm:flex-row gap-2 bg-purple-50 p-3 rounded-2xl border border-purple-200">
                                <input
                                  type="text"
                                  placeholder={
                                    lang === 'ar'
                                      ? 'أدخل رقم مرجع تحويل InstaPay'
                                      : 'Enter InstaPay Ref Code'
                                  }
                                  value={orderInstaPayRef}
                                  onChange={(e) => setOrderInstaPayRef(e.target.value)}
                                  className="flex-1 px-3 py-2 rounded-xl border border-purple-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-purple-500"
                                />
                                <input
                                  type="text"
                                  placeholder={
                                    lang === 'ar'
                                      ? 'حسابك المرسل (اختياري)'
                                      : 'Your IPA (optional)'
                                  }
                                  value={orderInstaPaySender}
                                  onChange={(e) => setOrderInstaPaySender(e.target.value)}
                                  className="px-3 py-2 rounded-xl border border-purple-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-purple-500"
                                />
                                <button
                                  type="button"
                                  disabled={submittingInstaPay}
                                  onClick={() => handleSubmitOrderInstaPayRef(trackedOrder.id)}
                                  className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-extrabold text-xs disabled:opacity-50 shrink-0"
                                >
                                  {lang === 'ar' ? 'تأكيد التحويل' : 'Confirm Paid'}
                                </button>
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    )}

                    {/* Interactive Animated Step Progress Bar */}
                    {trackedOrder.status !== 'cancelled' && (
                      <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-3">
                        <div className="grid grid-cols-6 gap-1.5">
                          {ORDER_STEPS.map((st, idx) => {
                            const currentIdx = ORDER_STEPS.indexOf(trackedOrder.status);
                            const done = currentIdx > idx;
                            const current = currentIdx === idx;
                            const StepIcon =
                              st === 'assigned'
                                ? Check
                                : st === 'accepted'
                                ? StoreIcon
                                : st === 'preparing'
                                ? ChefHat
                                : st === 'picked_up'
                                ? Package
                                : st === 'on_the_way'
                                ? Bike
                                : CheckCircle2;
                            return (
                              <div key={st} className="flex flex-col items-center text-center gap-1.5">
                                <div
                                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all ${
                                    current
                                      ? 'bg-gradient-to-br from-[#111834] to-violet-600 text-white shadow-md ring-4 ring-violet-500/20 animate-pulse'
                                      : done
                                      ? 'bg-teal-600 text-white shadow-sm'
                                      : 'bg-white text-slate-400 border border-slate-200'
                                  }`}
                                >
                                  <StepIcon className="w-4 h-4" />
                                </div>
                                <div
                                  className={`text-[10px] font-extrabold leading-tight truncate max-w-full ${
                                    current
                                      ? 'text-violet-800'
                                      : done
                                      ? 'text-teal-700'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {lang === 'ar'
                                    ? ORDER_STATUS_LABELS[st].ar
                                    : ORDER_STATUS_LABELS[st].en}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Order Items & Receipt Breakdown */}
                    <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs font-extrabold text-slate-800">
                        <span className="inline-flex items-center gap-1.5">
                          <Receipt className="w-3.5 h-3.5 text-violet-600" />
                          {lang === 'ar'
                            ? `تفاصيل الطلب (${trackedOrder.items.length})`
                            : `Order Summary (${trackedOrder.items.length})`}
                        </span>
                        <span className="text-[#111834]">
                          {trackedOrder.total} {t.egp}
                        </span>
                      </div>
                      <div className="space-y-1 border-t border-slate-200/70 pt-2">
                        {trackedOrder.items.map((item, idx) => (
                          <div
                            key={`${item.productId}-${idx}`}
                            className="flex items-center justify-between text-xs text-slate-700"
                          >
                            <span className="truncate">
                              <span className="font-extrabold text-teal-700">
                                {item.quantity}×
                              </span>{' '}
                              {lang === 'ar' ? item.nameAr : item.nameEn}
                            </span>
                            <span className="font-bold shrink-0">
                              {item.price * item.quantity} {t.egp}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {trackedOrder.driverId &&
                      ['accepted', 'preparing', 'picked_up', 'on_the_way'].includes(
                        trackedOrder.status
                      ) && (
                        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 font-extrabold text-emerald-900">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                            <span>
                              {['accepted', 'preparing'].includes(trackedOrder.status)
                                ? lang === 'ar'
                                  ? '🛵 الكابتن يتحرك الآن نحو المتجر عبر أسرع مسار'
                                  : '🛵 Rider heading to store via fastest route'
                                : lang === 'ar'
                                ? '🛵 الكابتن في طريقه إليك الآن عبر المسار الفعلي'
                                : '🛵 Rider heading to you via live road route'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-teal-800">
                            {liveDriverDistKm != null && (
                              <span className="px-2 py-0.5 rounded-lg bg-white border border-emerald-200">
                                🛣️ {liveDriverDistKm} {t.km}
                              </span>
                            )}
                            {liveDriverEtaMin != null && (
                              <span className="px-2 py-0.5 rounded-lg bg-white border border-emerald-200">
                                ⏱️ ~{liveDriverEtaMin} {t.min}
                              </span>
                            )}
                            {liveRouteSourceLabel && (
                              <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px]">
                                {liveRouteSourceLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                    <CartoMap
                      center={{
                        lat: trackedOrder.deliveryLat,
                        lng: trackedOrder.deliveryLng,
                      }}
                      markers={trackingMarkers}
                      polylines={trackingPolylines}
                      heightClass="h-64"
                    />

                    {/* Assigned Rider + Live Chat */}
                    {trackedOrder.driverName && (
                      <div className="bg-slate-900 text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-emerald-500 text-slate-950 flex items-center justify-center text-xl">
                            {trackedOrder.driverVehicle
                              ? VEHICLE_LABELS[trackedOrder.driverVehicle].emoji
                              : '🛵'}
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">
                              {t.assignedDriver}
                            </div>
                            <div className="font-extrabold text-sm">
                              {trackedOrder.driverName} • {trackedOrder.driverRating}★
                            </div>
                            {trackedOrder.dispatchScore && (
                              <div className="text-[11px] text-emerald-300">
                                {lang === 'ar'
                                  ? trackedOrder.dispatchScore.reasonAr
                                  : trackedOrder.dispatchScore.reasonEn}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {liveDriverDistKm != null && (
                            <span className="px-2.5 py-1.5 rounded-xl bg-white/10 text-xs font-bold">
                              📍 {liveDriverDistKm} {t.km}
                            </span>
                          )}
                          <button
                            onClick={() => setChatOrderId(trackedOrder.id)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
                          >
                            <MessageSquare className="w-4 h-4" />
                            {t.chatWithDriver}
                          </button>
                          {trackedOrder.driverPhone && (
                            <a
                              href={`tel:${trackedOrder.driverPhone}`}
                              className="p-2 rounded-xl bg-white/10 hover:bg-white/20"
                              title={trackedOrder.driverPhone}
                            >
                              <Phone className="w-4 h-4" />
                            </a>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Expandable Timeline */}
                    {trackedOrder.timeline.length > 0 && (
                      <div className="border-t border-slate-100 pt-3">
                        <button
                          onClick={() => setShowTimeline(!showTimeline)}
                          className="text-xs font-extrabold text-slate-600 flex items-center gap-1.5"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          {lang === 'ar'
                            ? `سجل مراحل الطلب (${trackedOrder.timeline.length})`
                            : `Order Timeline (${trackedOrder.timeline.length})`}
                        </button>
                        {showTimeline && (
                          <div className="mt-2.5 space-y-2 ps-2 border-s-2 border-teal-200">
                            {trackedOrder.timeline.map((ev, i) => (
                              <div key={i} className="text-xs ps-3">
                                <span className="font-bold text-slate-900">
                                  {lang === 'ar' ? ev.noteAr : ev.noteEn}
                                </span>
                                <span className="text-[11px] text-slate-400 ms-2">
                                  {new Date(ev.timestamp).toLocaleTimeString()}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Post-Delivery 5-Star Rating */}
                    {trackedOrder.status === 'delivered' &&
                      !trackedOrder.ratingGiven && (
                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
                          <h4 className="font-extrabold text-sm text-slate-900">
                            {lang === 'ar'
                              ? 'قيّم تجربتك مع المتجر والكابتن'
                              : 'Rate Store & Delivery Rider'}
                          </h4>
                          <div className="grid grid-cols-2 gap-3 text-xs">
                            <div>
                              <div className="font-bold mb-1">
                                {lang === 'ar' ? 'تقييم المتجر' : 'Store Rating'}
                              </div>
                              <div className="flex gap-1">
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <button
                                    key={n}
                                    type="button"
                                    onClick={() =>
                                      setReviewDraft({ ...reviewDraft, storeRating: n })
                                    }
                                    className="p-1"
                                  >
                                    <Star
                                      className={`w-5 h-5 ${
                                        n <= reviewDraft.storeRating
                                          ? 'fill-amber-400 text-amber-400'
                                          : 'text-slate-300'
                                      }`}
                                    />
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div>
                              <div className="font-bold mb-1">
                                {lang === 'ar' ? 'تقييم الدليفري' : 'Rider Rating'}
                              </div>
                              <div className="flex gap-1">
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <button
                                    key={n}
                                    type="button"
                                    onClick={() =>
                                      setReviewDraft({ ...reviewDraft, driverRating: n })
                                    }
                                    className="p-1"
                                  >
                                    <Star
                                      className={`w-5 h-5 ${
                                        n <= reviewDraft.driverRating
                                          ? 'fill-amber-400 text-amber-400'
                                          : 'text-slate-300'
                                      }`}
                                    />
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={reviewDraft.comment}
                            onChange={(e) =>
                              setReviewDraft({ ...reviewDraft, comment: e.target.value })
                            }
                            placeholder={
                              lang === 'ar'
                                ? 'تعليق قصير (اختياري)...'
                                : 'Short comment (optional)...'
                            }
                            className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs"
                          />
                          <button
                            onClick={() => handleSubmitReview(trackedOrder.id)}
                            disabled={submittingReview}
                            className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold"
                          >
                            {lang === 'ar' ? 'إرسال التقييم' : 'Submit Review'}
                          </button>
                        </div>
                      )}

                    {trackedOrder.ratingGiven && (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-xs font-bold text-emerald-800 flex items-center justify-between">
                        <span>
                          ✅ {lang === 'ar' ? 'تم تقييم الطلب:' : 'Reviewed:'} 🏪{' '}
                          {trackedOrder.ratingGiven.storeRating}★ • 🛵{' '}
                          {trackedOrder.ratingGiven.driverRating}★
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Orders History List */}
                <div className="lg:col-span-5 space-y-2.5">
                  {orders.map((order) => (
                    <button
                      key={order.id}
                      onClick={() => setSelectedOrderId(order.id)}
                      className={`w-full text-start bg-white rounded-2xl border p-4 transition flex items-center justify-between gap-3 ${
                        trackedOrder?.id === order.id
                          ? 'border-teal-500 ring-2 ring-teal-100 shadow-sm'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-slate-400">
                          {order.id} • {order.items.length}{' '}
                          {lang === 'ar' ? 'منتجات' : 'items'}
                        </div>
                        <div className="font-extrabold text-sm text-slate-900 truncate">
                          {lang === 'ar' ? order.storeNameAr : order.storeNameEn}
                        </div>
                        <div className="text-xs text-slate-500">
                          {order.total} {t.egp}
                          {order.promoCode ? ` • 🏷️ ${order.promoCode}` : ''}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 shrink-0">
                        {lang === 'ar'
                          ? ORDER_STATUS_LABELS[order.status].ar
                          : ORDER_STATUS_LABELS[order.status].en}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {tab === 'prefs' && prefs && (
          <section className="max-w-3xl mx-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-extrabold text-slate-900">{t.prefsTitle}</h2>
              <button
                onClick={handleLogout}
                className="px-3.5 py-2 rounded-xl bg-rose-50 text-rose-600 text-xs font-extrabold flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                {t.logout}
              </button>
            </div>

            <div className="bg-gradient-to-br from-slate-900 to-teal-900 text-white rounded-3xl p-5 space-y-3 shadow-lg">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  {t.aiLearnedTitle}
                </h3>
                <span className="text-xs bg-white/15 px-3 py-1 rounded-full font-bold">
                  {prefs.learnedAffinities?.signalCount ?? 0} {t.signalsRecorded}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(prefs.learnedAffinities?.topTags ?? []).length === 0 ? (
                  <span className="text-xs text-teal-100">
                    {lang === 'ar'
                      ? 'اطلب أو اسأل المساعد الذكي ليبدأ في تعلم تفضيلاتك تلقائياً'
                      : 'Place an order or ask AI to build your taste profile'}
                  </span>
                ) : (
                  prefs.learnedAffinities?.topTags.map((item) => (
                    <span
                      key={item.key}
                      className="px-2.5 py-1 rounded-xl bg-white/15 text-xs font-bold"
                    >
                      #{item.key} ({item.weight})
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 shadow-sm">
              <div>
                <div className="text-xs font-extrabold text-slate-700 mb-2">
                  {t.favCategories}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(STORE_CATEGORY_LABELS) as StoreCategory[]).map((cat) => {
                    const active = prefs.favoriteCategories.includes(cat);
                    const label = STORE_CATEGORY_LABELS[cat];
                    return (
                      <button
                        key={cat}
                        onClick={() =>
                          setPrefs({
                            ...prefs,
                            favoriteCategories: active
                              ? prefs.favoriteCategories.filter((c) => c !== cat)
                              : [...prefs.favoriteCategories, cat],
                          })
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          active
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {label.emoji} {lang === 'ar' ? label.ar : label.en}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-xs font-extrabold text-slate-700 mb-2">
                  {t.favTags}
                </div>
                <div className="flex flex-wrap gap-2">
                  {PREFERENCE_TAGS.map((tag) => {
                    const active = prefs.preferredTags.includes(tag.key);
                    return (
                      <button
                        key={tag.key}
                        onClick={() =>
                          setPrefs({
                            ...prefs,
                            preferredTags: active
                              ? prefs.preferredTags.filter((x) => x !== tag.key)
                              : [...prefs.preferredTags, tag.key],
                          })
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          active
                            ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {tag.emoji} {lang === 'ar' ? tag.ar : tag.en}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t.priceTier}
                  </label>
                  <select
                    value={prefs.priceTier}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        priceTier: e.target.value as UserPreferences['priceTier'],
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
                  >
                    {(['budget', 'balanced', 'premium'] as const).map((tier) => (
                      <option key={tier} value={tier}>
                        {lang === 'ar'
                          ? PRICE_TIER_LABELS[tier].ar
                          : PRICE_TIER_LABELS[tier].en}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t.priority}
                  </label>
                  <select
                    value={prefs.deliveryPriority}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        deliveryPriority: e.target
                          .value as UserPreferences['deliveryPriority'],
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
                  >
                    {(['fastest', 'cheapest', 'balanced'] as const).map((p) => (
                      <option key={p} value={p}>
                        {lang === 'ar'
                          ? PRIORITY_LABELS[p].ar
                          : PRIORITY_LABELS[p].en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t.dietaryNotes}
                </label>
                <textarea
                  rows={2}
                  value={prefs.dietaryNotes}
                  onChange={(e) =>
                    setPrefs({ ...prefs, dietaryNotes: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <button
                onClick={handleSavePrefs}
                disabled={savingPrefs}
                className="w-full py-3.5 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-sm shadow"
              >
                {t.savePrefs}
              </button>
            </div>
          </section>
        )}
      </main>

      {/* Pro Store Menu Modal */}
      {activeStore && (
        <StoreMenuModal
          lang={lang}
          activeStore={activeStore}
          onClose={() => setActiveStore(null)}
          storeMenuSearch={storeMenuSearch}
          setStoreMenuSearch={setStoreMenuSearch}
          getProductQtyInCart={getProductQtyInCart}
          onAddProduct={addProductToCart}
          onUpdateCartQty={updateCartQty}
          onOpenCart={() => setTab('cart')}
          cartCount={cartCount}
          cartSubtotal={cartSubtotal}
          cartStoreName={
            cartStore
              ? lang === 'ar'
                ? cartStore.nameAr
                : cartStore.nameEn
              : null
          }
          isStoreFavorited={isFavorited('store', activeStore.store.id)}
          onToggleStoreFavorite={() => toggleFavorite('store', activeStore.store.id)}
          isProductFavorited={(productId) => isFavorited('product', productId)}
          onToggleProductFavorite={(productId) => toggleFavorite('product', productId)}
          egpLabel={t.egp}
          kmLabel={t.km}
          minLabel={t.min}
          addToCartLabel={t.addToCart}
        />
      )}

      {/* Precision Address & Map Picker Modal */}
      {token && (
        <AddressPickerModal
          open={gpsModalOpen}
          lang={lang}
          token={token}
          current={gps}
          savedAddresses={savedAddresses}
          onClose={() => setGpsModalOpen(false)}
          onConfirm={(next) => {
            manualOverrideRef.current = true;
            persistCustomerLocation(next, 'manual');
            showToast(
              lang === 'ar'
                ? 'تم حفظ وتحديث موقع التوصيل والـ GPS'
                : 'Delivery address & GPS saved'
            );
          }}
          onAddressSaved={(saved) => {
            setSavedAddresses((prev) => [saved, ...prev]);
            showToast(lang === 'ar' ? 'تم حفظ العنوان' : 'Address saved');
          }}
        />
      )}

      {/* Live Order Chat Drawer */}
      {token && user && (
        <OrderChatDrawer
          orderId={chatOrderId}
          token={token}
          lang={lang}
          currentUserId={user.id}
          driverName={
            orders.find((o) => o.id === chatOrderId)?.driverName ?? null
          }
          liveMessages={liveOrderMessages}
          onClose={() => setChatOrderId(null)}
          onMessageSent={(msg) =>
            setLiveOrderMessages((prev) =>
              prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
            )
          }
        />
      )}

      {/* Carto Wallet & Loyalty Modal */}
      {walletModalOpen && wallet && (
        <div className="fixed inset-0 z-[1100] bg-[#111834]/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl max-h-[88vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-violet-100 text-violet-700 flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">
                    {lang === 'ar' ? 'محفظة ونقاط كارتو' : 'Carto Wallet & Loyalty'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'ar'
                      ? 'ادفع بضغطة واحدة واكسب نقاط ولاء مع كل طلب'
                      : 'Pay instantly & earn cashback points on every order'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setWalletModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-gradient-to-br from-[#111834] to-violet-700 text-white rounded-3xl p-5 grid grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] text-violet-200">
                  {lang === 'ar' ? 'الرصيد المتاح' : 'Available Balance'}
                </div>
                <div className="text-2xl font-extrabold mt-0.5">
                  {wallet.balance} <span className="text-xs">{t.egp}</span>
                </div>
              </div>
              <div className="border-s border-white/15 ps-4">
                <div className="text-[11px] text-amber-300">
                  {lang === 'ar' ? 'نقاط الولاء' : 'Loyalty Points'}
                </div>
                <div className="text-2xl font-extrabold mt-0.5 text-amber-300">
                  {wallet.loyaltyPoints} ✨
                </div>
              </div>
            </div>

            <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
              <div className="text-xs font-extrabold text-slate-900">
                {lang === 'ar'
                  ? 'شحن المحفظة بتحويل فعلي (مراجعة فورية):'
                  : 'Real-Money Wallet Top-Up (Transfer Verification):'}
              </div>

              {topupForm.method === 'instapay' && (
                <InstaPayPayCard
                  lang={lang}
                  config={paymentConfig}
                  amount={
                    Number(topupForm.amount) ||
                    paymentConfig?.minTopUpEgp ||
                    20
                  }
                />
              )}

              {paymentConfig && (
                <div className="text-[11px] bg-white border border-violet-200 rounded-xl p-2.5 space-y-1 text-slate-700">
                  {paymentConfig.instapayHandle && (
                    <div>
                      <span className="font-bold text-violet-700">InstaPay: </span>
                      <span dir="ltr" className="font-mono font-bold">
                        {paymentConfig.instapayHandle}
                      </span>
                    </div>
                  )}
                  {paymentConfig.vodafoneCashNumber && (
                    <div>
                      <span className="font-bold text-rose-700">Vodafone Cash: </span>
                      <span dir="ltr" className="font-mono font-bold">
                        {paymentConfig.vodafoneCashNumber}
                      </span>
                    </div>
                  )}
                  {paymentConfig.bankAccountInfo && (
                    <div>
                      <span className="font-bold text-slate-800">
                        {lang === 'ar' ? 'حساب بنكي: ' : 'Bank: '}
                      </span>
                      <span className="font-semibold">
                        {paymentConfig.bankAccountInfo}
                      </span>
                    </div>
                  )}
                  {!paymentConfig.instapayHandle &&
                    !paymentConfig.vodafoneCashNumber &&
                    !paymentConfig.bankAccountInfo && (
                      <div className="text-amber-700 font-semibold">
                        {lang === 'ar'
                          ? 'يرجى التواصل مع الإدارة لتفعيل بيانات حسابات الاستلام في الإعدادات.'
                          : 'Receiving accounts are not configured yet in Admin Settings.'}
                      </div>
                    )}
                </div>
              )}

              <form onSubmit={handleSubmitTopUpRequest} className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={paymentConfig?.minTopUpEgp ?? 20}
                    step="1"
                    required
                    placeholder={
                      lang === 'ar'
                        ? `المبلغ (حد أدنى ${paymentConfig?.minTopUpEgp ?? 20})`
                        : `Amount (min ${paymentConfig?.minTopUpEgp ?? 20})`
                    }
                    value={topupForm.amount}
                    onChange={(e) =>
                      setTopupForm((f) => ({ ...f, amount: e.target.value }))
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                  <select
                    value={topupForm.method}
                    onChange={(e) =>
                      setTopupForm((f) => ({
                        ...f,
                        method: e.target.value as typeof f.method,
                      }))
                    }
                    className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-violet-500"
                  >
                    <option value="instapay">InstaPay</option>
                    <option value="vodafone_cash">Vodafone Cash</option>
                    <option value="orange_cash">Orange Cash</option>
                    <option value="etisalat_cash">Etisalat Cash</option>
                    <option value="bank">
                      {lang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}
                    </option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder={
                      lang === 'ar' ? 'رقم مرجع العملية / التحويل' : 'Transfer Ref Code'
                    }
                    value={topupForm.referenceCode}
                    onChange={(e) =>
                      setTopupForm((f) => ({ ...f, referenceCode: e.target.value }))
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                  <input
                    type="text"
                    required
                    placeholder={
                      lang === 'ar' ? 'رقمك / حساب المحول منه' : 'Sender Phone / Handle'
                    }
                    value={topupForm.senderInfo}
                    onChange={(e) =>
                      setTopupForm((f) => ({ ...f, senderInfo: e.target.value }))
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={walletBusy}
                  className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold text-xs disabled:opacity-50 transition"
                >
                  {lang === 'ar'
                    ? 'إرسال طلب تأكيد الشحن'
                    : 'Submit Transfer Confirmation'}
                </button>
              </form>

              {topupRequests.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-bold text-slate-600">
                    {lang === 'ar' ? 'طلبات الشحن الأخيرة:' : 'Recent Top-Up Requests:'}
                  </div>
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {topupRequests.slice(0, 5).map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px]"
                      >
                        <div className="truncate">
                          <span className="font-bold">{req.amount} EGP</span> •{' '}
                          <span className="font-mono">{req.referenceCode}</span>
                          {req.adminNote && (
                            <span className="text-slate-500"> — {req.adminNote}</span>
                          )}
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full font-bold text-[10px] ${
                            req.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-700'
                              : req.status === 'rejected'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {req.status === 'approved'
                            ? lang === 'ar'
                              ? 'مقبول'
                              : 'Approved'
                            : req.status === 'rejected'
                            ? lang === 'ar'
                              ? 'مرفوض'
                              : 'Rejected'
                            : lang === 'ar'
                            ? 'قيد المراجعة'
                            : 'Pending'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              disabled={walletBusy || wallet.loyaltyPoints < 100}
              onClick={handleRedeemPoints}
              className="w-full py-3 rounded-2xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-extrabold text-xs disabled:opacity-40 transition"
            >
              {lang === 'ar'
                ? `استبدال النقاط برصيد (كل 100 نقطة = 25 ج.م)`
                : `Redeem Points (100 pts = 25 EGP)`}
            </button>

            <div className="space-y-2">
              <div className="text-xs font-extrabold text-slate-700">
                {lang === 'ar' ? 'آخر العمليات' : 'Recent Transactions'}
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {wallet.transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 truncate">
                        {lang === 'ar' ? tx.descriptionAr : tx.descriptionEn}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(tx.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <span
                      className={`font-extrabold shrink-0 ${
                        tx.amount >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {tx.amount !== 0
                        ? `${tx.amount > 0 ? '+' : ''}${tx.amount} ${t.egp}`
                        : `${tx.pointsDelta > 0 ? '+' : ''}${tx.pointsDelta} pts`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Quick-Cart Pill (opposite FloatingAIRobot so they never collide) */}
      {token && user && cartCount > 0 && (tab === 'home' || tab === 'ai') && !activeStore && (
        <button
          type="button"
          onClick={() => setTab('cart')}
          className="fixed bottom-24 md:bottom-6 start-4 sm:start-5 z-40 max-w-[calc(100vw-6.5rem)] px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white shadow-[0_16px_32px_-8px_rgba(13,148,136,0.6)] border border-white/25 flex items-center gap-2.5 active:scale-95 transition animate-carto-pop"
        >
          <span className="w-7 h-7 rounded-xl bg-white/20 flex items-center justify-center text-xs font-extrabold shrink-0">
            {cartCount}
          </span>
          <div className="text-start min-w-0">
            <div className="text-[11px] font-extrabold leading-tight truncate">
              {lang === 'ar' ? 'السلة' : 'View Cart'} • {cartSubtotal} {t.egp}
            </div>
            {cartStore && (
              <div className="text-[9px] text-emerald-100 truncate">
                {lang === 'ar' ? cartStore.nameAr : cartStore.nameEn}
              </div>
            )}
          </div>
          <ShoppingBag className="w-4 h-4 shrink-0" />
        </button>
      )}

      {/* Floating AI Robot Assistant */}
      {token && user && (
        <FloatingAIRobot
          lang={lang}
          token={token}
          lat={gps.lat}
          lng={gps.lng}
          activeAddressText={gps.address}
          onAddProduct={(product, store) => addProductToCart(product, store)}
          onApplyBundle={async (bundle, suggestions) => {
            if (!bundle.storeId || bundle.items.length === 0) return;
            const resolvedStore =
              suggestions?.[0]?.store ??
              stores.find((s) => s.id === bundle.storeId) ??
              null;
            const entries: CartEntry[] = [];
            for (const item of bundle.items) {
              const found = suggestions?.find((s) => s.product.id === item.productId);
              if (found) {
                entries.push({ product: found.product, quantity: item.quantity });
              }
            }
            if (entries.length === 0) {
              try {
                const storeRes = await apiRequest<{
                  store: Store;
                  products: Product[];
                }>(`/api/stores/${bundle.storeId}?lat=${gps.lat}&lng=${gps.lng}`, {}, token);
                for (const item of bundle.items) {
                  const match = storeRes.products.find(
                    (p) => p.id === item.productId && p.isAvailable
                  );
                  if (match) entries.push({ product: match, quantity: item.quantity });
                }
                if (entries.length > 0) {
                  setCartStore(storeRes.store);
                  setCartItems(entries);
                  setAiAssistedOrder(true);
                  setAppliedPromo(null);
                  setTab('cart');
                  showToast(
                    lang === 'ar'
                      ? 'تم تجهيز طلبك الذكي في السلة!'
                      : 'AI order built and added to cart!'
                  );
                  return;
                }
              } catch {
                // fallback handled below
              }
            }
            if (resolvedStore && entries.length > 0) {
              setCartStore(resolvedStore);
              setCartItems(entries);
              setAiAssistedOrder(true);
              setAppliedPromo(null);
              setTab('cart');
              showToast(
                lang === 'ar'
                  ? 'تم تجهيز طلبك الذكي في السلة!'
                  : 'AI order built and added to cart!'
              );
            }
          }}
        />
      )}

      {/* Floating 3D Glass Mobile Bottom Dock */}
      <nav className="md:hidden fixed bottom-3 inset-x-3 z-40 rounded-3xl bg-[#111834]/95 backdrop-blur-xl border border-violet-400/25 shadow-[0_18px_40px_-8px_rgba(17,24,52,0.55)] pb-safe">
        <div className="max-w-3xl mx-auto grid grid-cols-5 py-1.5 px-1">
          {(
            [
              { id: 'home', label: t.tabHome, icon: Home },
              { id: 'ai', label: t.tabAI, icon: Bot },
              { id: 'cart', label: t.tabCart, icon: ShoppingBag, badge: cartCount },
              { id: 'orders', label: t.tabOrders, icon: Package },
              { id: 'prefs', label: t.tabPrefs, icon: Heart },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`relative flex flex-col items-center justify-center py-1 text-[10px] font-extrabold transition-all duration-200 ${
                  active ? 'text-teal-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                <span
                  className={`flex items-center justify-center w-9 h-8 rounded-2xl mb-0.5 transition-all duration-200 ${
                    active
                      ? '-translate-y-1.5 bg-gradient-to-br from-violet-500 to-teal-400 text-white shadow-[0_10px_20px_-4px_rgba(45,212,191,0.55)] animate-carto-pop'
                      : ''
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span>{item.label}</span>
                {'badge' in item && item.badge ? (
                  <span className="absolute top-0.5 end-2 bg-orange-500 text-white text-[10px] font-extrabold min-w-4 h-4 px-1 rounded-full flex items-center justify-center shadow animate-bounce">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
