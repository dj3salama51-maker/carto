import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  Calculator,
  CheckCircle2,
  Clock,
  Compass,
  Cpu,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  MessageSquare,
  Package,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store as StoreIcon,
  Tag,
  Trash2,
  Truck,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_CAIRO_CENTER,
  ORDER_STATUS_LABELS,
  STORE_CATEGORY_LABELS,
  VEHICLE_LABELS,
  type AIApiKeyRecord,
  type AIProviderType,
  type DeliveryZone,
  type DriverMatchCandidate,
  type DriverPayout,
  type DriverProfile,
  type ExecutiveAnalytics,
  type GeocodeResult,
  type InstaPayReceipt,
  type LanguageCode,
  type Order,
  type OrderMessage,
  type PaymentReceivingConfig,
  type Product,
  type PromoCode,
  type Store,
  type StoreCategory,
  type SystemMetrics,
  type UserProfile,
  type VehicleType,
  type WalletTopUpRequest,
} from '@carto/shared';
import { apiRequest } from './api';
import { AccountingPricingPanel } from './components/AccountingPricingPanel';
import { CartoMap, type MapMarker } from './components/CartoMap';
import { InstallAppButton } from './components/InstallAppButton';

type AdminTab =
  | 'overview'
  | 'orders'
  | 'stores'
  | 'products'
  | 'drivers'
  | 'zones'
  | 'analytics'
  | 'accounting'
  | 'promos'
  | 'architecture'
  | 'settings';

const SOCKET_URL = import.meta.env.VITE_API_URL ?? '';

const PROVIDER_MODEL_PRESETS: Record<AIProviderType, string[]> = {
  gemini: ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-pro'],
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-32b', 'openai/gpt-oss-120b'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
};

interface LiveEventLog {
  id: string;
  time: string;
  text: string;
}

export default function App() {
  const [lang, setLang] = useState<LanguageCode>('ar');
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem('carto_admin_token')
  );
  const [adminUser, setAdminUser] = useState<UserProfile | null>(null);
  const [tab, setTab] = useState<AdminTab>('overview');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [authError, setAuthError] = useState('');

  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [drivers, setDrivers] = useState<DriverProfile[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [analytics, setAnalytics] = useState<ExecutiveAnalytics | null>(null);
  const [payouts, setPayouts] = useState<DriverPayout[]>([]);
  const [newZone, setNewZone] = useState({
    nameAr: '',
    nameEn: '',
    city: 'Cairo',
    centerLat: DEFAULT_CAIRO_CENTER.lat,
    centerLng: DEFAULT_CAIRO_CENTER.lng,
    radiusKm: 4,
    surgeMultiplier: 1.0,
  });
  const [eventLogs, setEventLogs] = useState<LiveEventLog[]>([]);
  const [accountingRefreshTick, setAccountingRefreshTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  // Production Settings: Multi-API AI Key Pool, Top-Up Queue, Receiving Config, Merchants & Security
  const [aiKeys, setAiKeys] = useState<AIApiKeyRecord[]>([]);
  const [aiKeyForm, setAiKeyForm] = useState<{
    label: string;
    provider: AIProviderType;
    apiKey: string;
    model: string;
    priority: number;
  }>({
    label: '',
    provider: 'gemini',
    apiKey: '',
    model: PROVIDER_MODEL_PRESETS.gemini[0],
    priority: 1,
  });
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [discoveredModels, setDiscoveredModels] = useState<Record<string, string[]>>({});
  const [discoveringFor, setDiscoveringFor] = useState<string | null>(null);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [topupRequests, setTopupRequests] = useState<WalletTopUpRequest[]>([]);
  const [paymentConfigForm, setPaymentConfigForm] = useState({
    instapayHandle: '',
    instapayLink: '',
    instapayReceiverName: '',
    vodafoneCashNumber: '',
    bankAccountInfo: '',
    minTopUpEgp: 20,
  });
  const [instapayWebhook, setInstapayWebhook] = useState<{
    webhookUrl: string;
    secret: string;
    receipts: InstaPayReceipt[];
  }>({ webhookUrl: '', secret: '', receipts: [] });
  const [merchantForm, setMerchantForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '+2010',
    storeId: '',
  });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
  });
  const [purgingDemo, setPurgingDemo] = useState(false);

  // Filters
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'all' | 'active' | 'pending' | 'delivered' | 'cancelled'
  >('all');
  const [storeSearch, setStoreSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [productStoreFilter, setProductStoreFilter] = useState('all');
  const [driverSearch, setDriverSearch] = useState('');

  // Order Inspector Modal
  const [inspectedOrder, setInspectedOrder] = useState<Order | null>(null);
  const [orderCandidates, setOrderCandidates] = useState<DriverMatchCandidate[]>([]);
  const [orderMessages, setOrderMessages] = useState<OrderMessage[]>([]);

  // Store Create / Edit Modal
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [editingStoreId, setEditingStoreId] = useState<string | null>(null);
  const [storeGeoQuery, setStoreGeoQuery] = useState('');
  const [storeGeoResults, setStoreGeoResults] = useState<GeocodeResult[]>([]);
  const [storeGeoSearching, setStoreGeoSearching] = useState(false);
  const [storeReversing, setStoreReversing] = useState(false);
  const [storeForm, setStoreForm] = useState({
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    descriptionEn: '',
    category: 'restaurant' as StoreCategory,
    addressAr: 'وسط البلد، القاهرة',
    addressEn: 'Downtown, Cairo',
    lat: DEFAULT_CAIRO_CENTER.lat + 0.004,
    lng: DEFAULT_CAIRO_CENTER.lng - 0.004,
    prepMinutes: 15,
    deliveryFeeBase: 15,
    imageEmoji: '🏪',
    coverUrl: '',
    badgeAr: '',
    badgeEn: '',
    tagsText: 'daily, fast',
    isOpen: true,
  });

  // Product Create / Edit Modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productForm, setProductForm] = useState({
    storeId: '',
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    descriptionEn: '',
    price: 100,
    weightKg: 0.5,
    imageEmoji: '📦',
    imageUrl: '',
    tagsText: 'daily',
    popular: false,
    isAvailable: true,
  });

  // Driver Create / Edit Modal
  const [driverModalOpen, setDriverModalOpen] = useState(false);
  const [editingDriverId, setEditingDriverId] = useState<string | null>(null);
  const [driverForm, setDriverForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '+201000000000',
    vehicleType: 'motorcycle' as VehicleType,
    plateNumber: '',
    lat: DEFAULT_CAIRO_CENTER.lat,
    lng: DEFAULT_CAIRO_CENTER.lng,
    isOnline: true,
    isAvailable: true,
  });

  const [newPromo, setNewPromo] = useState({
    code: '',
    descriptionAr: '',
    descriptionEn: '',
    discountType: 'percent' as 'percent' | 'fixed' | 'free_delivery',
    value: 15,
    minOrder: 100,
    maxDiscount: 50,
  });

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

  const pushEvent = useCallback((text: string) => {
    setEventLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random()}`,
        time: new Date().toLocaleTimeString(),
        text,
      },
      ...prev.slice(0, 14),
    ]);
  }, []);

  const loadAll = useCallback(async () => {
    if (!token) return;
    try {
      const [
        meRes,
        metricsRes,
        ordersRes,
        driversRes,
        storesRes,
        productsRes,
        promosRes,
        zonesRes,
        analyticsRes,
        payoutsRes,
        aiKeysRes,
        topupsRes,
        payConfigRes,
        ipnInfoRes,
      ] = await Promise.all([
        apiRequest<{ user: UserProfile }>('/api/auth/me', {}, token),
        apiRequest<{ metrics: SystemMetrics }>('/api/admin/metrics', {}, token),
        apiRequest<{ orders: Order[] }>('/api/orders', {}, token),
        apiRequest<{ drivers: DriverProfile[] }>('/api/geo/drivers', {}, token),
        apiRequest<{ stores: Store[] }>('/api/stores', {}, token),
        apiRequest<{ products: Product[] }>('/api/admin/products', {}, token),
        apiRequest<{ promos: PromoCode[] }>('/api/promos?all=true', {}, token),
        apiRequest<{ zones: DeliveryZone[] }>('/api/zones', {}, token).catch(() => ({
          zones: [],
        })),
        apiRequest<{ analytics: ExecutiveAnalytics }>(
          '/api/admin/analytics',
          {},
          token
        ).catch(() => ({ analytics: null })),
        apiRequest<{ payouts: DriverPayout[] }>('/api/admin/payouts', {}, token).catch(
          () => ({ payouts: [] })
        ),
        apiRequest<{ keys: AIApiKeyRecord[] }>('/api/admin/ai-keys', {}, token).catch(
          () => ({ keys: [] })
        ),
        apiRequest<{ requests: WalletTopUpRequest[] }>(
          '/api/admin/topups',
          {},
          token
        ).catch(() => ({ requests: [] })),
        apiRequest<{ config: PaymentReceivingConfig }>(
          '/api/wallet/payment-config',
          {},
          token
        ).catch(() => ({ config: null })),
        apiRequest<{
          webhookUrl: string;
          secret: string;
          receipts: InstaPayReceipt[];
        }>('/api/admin/instapay-webhook-info', {}, token).catch(() => ({
          webhookUrl: '',
          secret: '',
          receipts: [],
        })),
      ]);
      setAdminUser(meRes.user);
      setMetrics(metricsRes.metrics);
      setOrders(ordersRes.orders);
      setDrivers(driversRes.drivers);
      setStores(storesRes.stores);
      setProducts(productsRes.products);
      setPromos(promosRes.promos);
      setZones(zonesRes.zones);
      if (analyticsRes.analytics) setAnalytics(analyticsRes.analytics);
      setPayouts(payoutsRes.payouts);
      setAiKeys(aiKeysRes.keys);
      setTopupRequests(topupsRes.requests);
      setInstapayWebhook(ipnInfoRes);
      if (payConfigRes.config) {
        setPaymentConfigForm({
          instapayHandle: payConfigRes.config.instapayHandle,
          instapayLink: payConfigRes.config.instapayLink ?? '',
          instapayReceiverName: payConfigRes.config.instapayReceiverName ?? '',
          vodafoneCashNumber: payConfigRes.config.vodafoneCashNumber,
          bankAccountInfo: payConfigRes.config.bankAccountInfo,
          minTopUpEgp: payConfigRes.config.minTopUpEgp,
        });
      }
    } catch {
      localStorage.removeItem('carto_admin_token');
      setToken(null);
      setAdminUser(null);
    }
  }, [token]);

  useEffect(() => {
    if (token) loadAll();
  }, [token, loadAll]);

  useEffect(() => {
    const adminId = adminUser?.id;
    if (!adminId || !token) return;
    const socket = io(SOCKET_URL || window.location.origin, {
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    socket.on('connect', () => {
      socket.emit('join:admin');
      loadAll();
    });

    socket.on('order:created', (order: Order) => {
      setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
      pushEvent(`📦 Order created: ${order.id} (${order.total} EGP)`);
      loadAll();
    });

    socket.on('order:updated', (order: Order) => {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)));
      setInspectedOrder((curr) => (curr && curr.id === order.id ? order : curr));
      pushEvent(`🔄 ${order.id} → ${order.status}`);
      loadAll();
    });

    socket.on('order:message', (msg: OrderMessage) => {
      pushEvent(`💬 [${msg.orderId}] ${msg.senderName}: ${msg.text}`);
      setOrderMessages((prev) =>
        prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
      );
    });

    socket.on(
      'driver:location',
      (payload: { driverId: string; lat: number; lng: number }) => {
        setDrivers((prev) =>
          prev.map((d) =>
            d.userId === payload.driverId
              ? { ...d, lat: payload.lat, lng: payload.lng }
              : d
          )
        );
      }
    );

    socket.on('driver:status', (updated: DriverProfile) => {
      setDrivers((prev) => {
        const exists = prev.some((d) => d.userId === updated.userId);
        return exists
          ? prev.map((d) => (d.userId === updated.userId ? updated : d))
          : [updated, ...prev];
      });
      pushEvent(
        `🛵 ${updated.name} is ${updated.isOnline ? 'Online' : 'Offline'}`
      );
    });

    socket.on('payout:updated', (payout: DriverPayout) => {
      setPayouts((prev) => [payout, ...prev.filter((p) => p.id !== payout.id)]);
      pushEvent(`💸 Payout ${payout.id}: ${payout.status}`);
    });

    socket.on('topup:updated', ({ topup }: { topup: WalletTopUpRequest }) => {
      setTopupRequests((prev) => [
        topup,
        ...prev.filter((t) => t.id !== topup.id),
      ]);
      pushEvent(`💳 Top-up ${topup.id}: ${topup.status} (${topup.amount} EGP)`);
    });

    socket.on('accounting:updated', () => {
      setAccountingRefreshTick((n) => n + 1);
      pushEvent('🧮 Driver ledger / settlement updated');
    });

    return () => {
      socket.disconnect();
    };
  }, [adminUser?.id, token, loadAll, pushEvent]);

  const handleLogin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setAuthError('');
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>(
        '/api/auth/login',
        { method: 'POST', body: JSON.stringify({ email, password }) }
      );
      if (res.user.role !== 'admin') {
        throw new Error('Admin privileges required');
      }
      localStorage.setItem('carto_admin_token', res.token);
      setToken(res.token);
    } catch (err) {
      setAuthError((err as Error).message);
    }
  };

  const inspectOrder = async (order: Order) => {
    setInspectedOrder(order);
    if (!token) return;
    try {
      const [candRes, msgRes] = await Promise.all([
        apiRequest<{ candidates: DriverMatchCandidate[] }>(
          `/api/orders/${order.id}/candidates`,
          {},
          token
        ),
        apiRequest<{ messages: OrderMessage[] }>(
          `/api/orders/${order.id}/messages`,
          {},
          token
        ),
      ]);
      setOrderCandidates(candRes.candidates);
      setOrderMessages(msgRes.messages);
    } catch {
      setOrderCandidates([]);
      setOrderMessages([]);
    }
  };

  const handleReassign = async (orderId: string, driverId: string) => {
    if (!token || !driverId) return;
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/orders/${orderId}/reassign`,
        { method: 'POST', body: JSON.stringify({ driverId }) },
        token
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      setInspectedOrder((curr) =>
        curr && curr.id === orderId ? res.order : curr
      );
      showToast(lang === 'ar' ? 'تم إعادة تعيين الدليفري' : 'Driver reassigned');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/orders/${orderId}/status`,
        { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) },
        token
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      loadAll();
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  useEffect(() => {
    if (!storeModalOpen || !token) return;
    const trimmed = storeGeoQuery.trim();
    if (trimmed.length < 2) {
      setStoreGeoResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setStoreGeoSearching(true);
      try {
        const res = await apiRequest<{ results: GeocodeResult[] }>(
          `/api/geo/search?q=${encodeURIComponent(trimmed)}&lang=${lang}&lat=${storeForm.lat}&lng=${storeForm.lng}`,
          {},
          token
        );
        setStoreGeoResults(res.results);
      } catch {
        setStoreGeoResults([]);
      } finally {
        setStoreGeoSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [storeGeoQuery, storeModalOpen, token, lang, storeForm.lat, storeForm.lng]);

  const handleStorePinMove = useCallback(
    async (lat: number, lng: number) => {
      setStoreForm((prev) => ({ ...prev, lat, lng }));
      if (!token) return;
      setStoreReversing(true);
      try {
        const res = await apiRequest<{ result: GeocodeResult }>(
          `/api/geo/reverse?lat=${lat}&lng=${lng}&lang=${lang}`,
          {},
          token
        );
        const resolved = res.result.shortName || res.result.displayName;
        if (resolved) {
          setStoreForm((prev) => {
            if (lang === 'ar') {
              const syncEn =
                !prev.addressEn.trim() || prev.addressEn === 'Downtown, Cairo';
              return {
                ...prev,
                lat,
                lng,
                addressAr: resolved,
                addressEn: syncEn ? resolved : prev.addressEn,
              };
            }
            const syncAr =
              !prev.addressAr.trim() || prev.addressAr === 'وسط البلد، القاهرة';
            return {
              ...prev,
              lat,
              lng,
              addressEn: resolved,
              addressAr: syncAr ? resolved : prev.addressAr,
            };
          });
        }
      } catch {
        // Keep manual coordinates if reverse geocode fails
      } finally {
        setStoreReversing(false);
      }
    },
    [token, lang]
  );

  const handleDetectStoreGps = () => {
    if (!navigator.geolocation) {
      showToast(
        lang === 'ar'
          ? 'المتصفح لا يدعم تحديد الموقع GPS'
          : 'Browser does not support GPS'
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleStorePinMove(
          Number(pos.coords.latitude.toFixed(6)),
          Number(pos.coords.longitude.toFixed(6))
        );
      },
      () => {
        showToast(
          lang === 'ar'
            ? 'تعذّر الوصول لموقعك؛ فعّل إذن الموقع أو حرّك الخريطة يدوياً'
            : 'Location access denied; drag or click the map instead'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // ---------- STORES CRUD HANDLERS ----------
  const openCreateStoreModal = () => {
    setEditingStoreId(null);
    setStoreGeoQuery('');
    setStoreGeoResults([]);
    setStoreForm({
      nameAr: '',
      nameEn: '',
      descriptionAr: 'متجر شريك جديد على منصة Carto',
      descriptionEn: 'New partner store on Carto',
      category: 'restaurant',
      addressAr: 'وسط البلد، القاهرة',
      addressEn: 'Downtown, Cairo',
      lat: DEFAULT_CAIRO_CENTER.lat + 0.004,
      lng: DEFAULT_CAIRO_CENTER.lng - 0.004,
      prepMinutes: 15,
      deliveryFeeBase: 15,
      imageEmoji: '🏪',
      coverUrl: '',
      badgeAr: '',
      badgeEn: '',
      tagsText: 'daily, fast',
      isOpen: true,
    });
    setStoreModalOpen(true);
  };

  const openEditStoreModal = (s: Store) => {
    setEditingStoreId(s.id);
    setStoreGeoQuery('');
    setStoreGeoResults([]);
    setStoreForm({
      nameAr: s.nameAr,
      nameEn: s.nameEn,
      descriptionAr: s.descriptionAr,
      descriptionEn: s.descriptionEn,
      category: s.category,
      addressAr: s.addressAr,
      addressEn: s.addressEn,
      lat: s.lat,
      lng: s.lng,
      prepMinutes: s.prepMinutes,
      deliveryFeeBase: s.deliveryFeeBase,
      imageEmoji: s.imageEmoji,
      coverUrl: s.coverUrl ?? '',
      badgeAr: s.badgeAr ?? '',
      badgeEn: s.badgeEn ?? '',
      tagsText: s.tags.join(', '),
      isOpen: s.isOpen,
    });
    setStoreModalOpen(true);
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const nameAr = storeForm.nameAr.trim() || storeForm.nameEn.trim();
    const nameEn = storeForm.nameEn.trim() || storeForm.nameAr.trim();
    const addressAr = storeForm.addressAr.trim() || storeForm.addressEn.trim();
    const addressEn = storeForm.addressEn.trim() || storeForm.addressAr.trim();
    const payload = {
      nameAr,
      nameEn,
      descriptionAr: storeForm.descriptionAr.trim() || 'متجر شريك على Carto',
      descriptionEn: storeForm.descriptionEn.trim() || 'Carto partner store',
      category: storeForm.category,
      addressAr,
      addressEn,
      lat: Number(storeForm.lat),
      lng: Number(storeForm.lng),
      prepMinutes: Number(storeForm.prepMinutes),
      deliveryFeeBase: Number(storeForm.deliveryFeeBase),
      imageEmoji: storeForm.imageEmoji.trim() || '🏪',
      coverUrl: storeForm.coverUrl.trim(),
      badgeAr: storeForm.badgeAr.trim(),
      badgeEn: storeForm.badgeEn.trim(),
      tags: storeForm.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      isOpen: storeForm.isOpen,
    };

    try {
      if (editingStoreId) {
        const res = await apiRequest<{ store: Store }>(
          `/api/admin/stores/${editingStoreId}`,
          { method: 'PUT', body: JSON.stringify(payload) },
          token
        );
        setStores((prev) =>
          prev.map((s) => (s.id === editingStoreId ? res.store : s))
        );
        showToast(lang === 'ar' ? 'تم تحديث بيانات المتجر!' : 'Store updated!');
      } else {
        const res = await apiRequest<{ store: Store }>(
          '/api/admin/stores',
          { method: 'POST', body: JSON.stringify(payload) },
          token
        );
        setStores((prev) => [res.store, ...prev]);
        showToast(lang === 'ar' ? 'تمت إضافة المتجر بنجاح!' : 'Store created!');
      }
      setStoreModalOpen(false);
      loadAll();
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDeleteStore = async (store: Store) => {
    if (!token) return;
    const confirmMsg =
      lang === 'ar'
        ? `هل أنت متأكد من حذف المتجر "${store.nameAr}" وجميع أصنافه؟`
        : `Delete store "${store.nameEn}" and all its items?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      await apiRequest(
        `/api/admin/stores/${store.id}`,
        { method: 'DELETE' },
        token
      );
      setStores((prev) => prev.filter((s) => s.id !== store.id));
      setProducts((prev) => prev.filter((p) => p.storeId !== store.id));
      loadAll();
      showToast(lang === 'ar' ? 'تم حذف المتجر وأصنافه' : 'Store deleted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  // ---------- PRODUCTS CRUD HANDLERS ----------
  const openCreateProductModal = () => {
    setEditingProductId(null);
    setProductForm({
      storeId:
        productStoreFilter !== 'all'
          ? productStoreFilter
          : stores[0]?.id ?? '',
      nameAr: '',
      nameEn: '',
      descriptionAr: 'منتج طازج عالي الجودة',
      descriptionEn: 'Fresh high-quality item',
      price: 95,
      weightKg: 0.5,
      imageEmoji: '🍽️',
      imageUrl: '',
      tagsText: 'daily, fast',
      popular: false,
      isAvailable: true,
    });
    setProductModalOpen(true);
  };

  const openEditProductModal = (p: Product) => {
    setEditingProductId(p.id);
    setProductForm({
      storeId: p.storeId,
      nameAr: p.nameAr,
      nameEn: p.nameEn,
      descriptionAr: p.descriptionAr,
      descriptionEn: p.descriptionEn,
      price: p.price,
      weightKg: p.weightKg,
      imageEmoji: p.imageEmoji,
      imageUrl: p.imageUrl ?? '',
      tagsText: p.tags.join(', '),
      popular: Boolean(p.popular),
      isAvailable: p.isAvailable,
    });
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const payload = {
      storeId: productForm.storeId,
      nameAr: productForm.nameAr.trim(),
      nameEn: productForm.nameEn.trim(),
      descriptionAr: productForm.descriptionAr.trim() || 'صنف متاح للطلب',
      descriptionEn: productForm.descriptionEn.trim() || 'Available item',
      price: Number(productForm.price),
      weightKg: Number(productForm.weightKg),
      imageEmoji: productForm.imageEmoji.trim() || '📦',
      imageUrl: productForm.imageUrl.trim(),
      tags: productForm.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      popular: productForm.popular,
      isAvailable: productForm.isAvailable,
    };

    try {
      if (editingProductId) {
        const res = await apiRequest<{ product: Product }>(
          `/api/admin/products/${editingProductId}`,
          { method: 'PUT', body: JSON.stringify(payload) },
          token
        );
        setProducts((prev) =>
          prev.map((p) => (p.id === editingProductId ? res.product : p))
        );
        showToast(lang === 'ar' ? 'تم تعديل الصنف!' : 'Product updated!');
      } else {
        const res = await apiRequest<{ product: Product }>(
          '/api/admin/products',
          { method: 'POST', body: JSON.stringify(payload) },
          token
        );
        setProducts((prev) => [res.product, ...prev]);
        showToast(lang === 'ar' ? 'تمت إضافة الصنف!' : 'Product added!');
      }
      setProductModalOpen(false);
      loadAll();
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!token) return;
    const confirmMsg =
      lang === 'ar'
        ? `هل تريد حذف الصنف "${product.nameAr}"؟`
        : `Delete product "${product.nameEn}"?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      await apiRequest(
        `/api/admin/products/${product.id}`,
        { method: 'DELETE' },
        token
      );
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      loadAll();
      showToast(lang === 'ar' ? 'تم حذف الصنف' : 'Product deleted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  // ---------- DRIVERS CRUD HANDLERS ----------
  const openCreateDriverModal = () => {
    setEditingDriverId(null);
    setDriverForm({
      name: '',
      email: '',
      password: '',
      phone: '+201000000000',
      vehicleType: 'motorcycle',
      plateNumber: 'ك ر ت 1001',
      lat: DEFAULT_CAIRO_CENTER.lat,
      lng: DEFAULT_CAIRO_CENTER.lng,
      isOnline: true,
      isAvailable: true,
    });
    setDriverModalOpen(true);
  };

  const openEditDriverModal = (d: DriverProfile) => {
    setEditingDriverId(d.userId);
    setDriverForm({
      name: d.name,
      email: d.email,
      password: '',
      phone: d.phone,
      vehicleType: d.vehicleType,
      plateNumber: d.plateNumber,
      lat: d.lat,
      lng: d.lng,
      isOnline: d.isOnline,
      isAvailable: d.isAvailable,
    });
    setDriverModalOpen(true);
  };

  const handleSaveDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;

    try {
      if (editingDriverId) {
        const payload: Record<string, unknown> = {
          name: driverForm.name.trim(),
          email: driverForm.email.trim(),
          phone: driverForm.phone.trim(),
          vehicleType: driverForm.vehicleType,
          plateNumber: driverForm.plateNumber.trim(),
          lat: Number(driverForm.lat),
          lng: Number(driverForm.lng),
          isOnline: driverForm.isOnline,
          isAvailable: driverForm.isAvailable,
        };
        if (driverForm.password.trim()) {
          payload.password = driverForm.password.trim();
        }
        const res = await apiRequest<{ driver: DriverProfile }>(
          `/api/admin/drivers/${editingDriverId}`,
          { method: 'PUT', body: JSON.stringify(payload) },
          token
        );
        setDrivers((prev) =>
          prev.map((d) => (d.userId === editingDriverId ? res.driver : d))
        );
        showToast(lang === 'ar' ? 'تم تعديل بيانات الدليفري!' : 'Driver updated!');
      } else {
        const res = await apiRequest<{ driver: DriverProfile }>(
          '/api/admin/drivers',
          {
            method: 'POST',
            body: JSON.stringify({
              name: driverForm.name.trim(),
              email: driverForm.email.trim(),
              password: driverForm.password.trim(),
              phone: driverForm.phone.trim(),
              vehicleType: driverForm.vehicleType,
              plateNumber: driverForm.plateNumber.trim(),
              lat: Number(driverForm.lat),
              lng: Number(driverForm.lng),
              isOnline: driverForm.isOnline,
            }),
          },
          token
        );
        setDrivers((prev) => [res.driver, ...prev]);
        showToast(lang === 'ar' ? 'تمت إضافة الدليفري!' : 'Driver added!');
      }
      setDriverModalOpen(false);
      loadAll();
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDeleteDriver = async (d: DriverProfile) => {
    if (!token) return;
    const confirmMsg =
      lang === 'ar'
        ? `هل أنت متأكد من حذف الدليفري "${d.name}"؟ سيتم إعادة أي طلب نشط لديه لقائمة الانتظار.`
        : `Delete driver "${d.name}"? Any active order will return to pending.`;
    if (!window.confirm(confirmMsg)) return;

    try {
      await apiRequest(
        `/api/admin/drivers/${d.userId}`,
        { method: 'DELETE' },
        token
      );
      setDrivers((prev) => prev.filter((item) => item.userId !== d.userId));
      loadAll();
      showToast(lang === 'ar' ? 'تم حذف الدليفري' : 'Driver deleted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCreateZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const res = await apiRequest<{ zone: DeliveryZone }>(
        '/api/admin/zones',
        { method: 'POST', body: JSON.stringify(newZone) },
        token
      );
      setZones((prev) => [...prev, res.zone]);
      setNewZone({
        nameAr: '',
        nameEn: '',
        city: 'Cairo',
        centerLat: DEFAULT_CAIRO_CENTER.lat,
        centerLng: DEFAULT_CAIRO_CENTER.lng,
        radiusKm: 4,
        surgeMultiplier: 1.0,
      });
      showToast(lang === 'ar' ? 'تمت إضافة المنطقة بنجاح!' : 'Delivery zone created!');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleUpdateZone = async (
    zoneId: string,
    patch: Partial<{ surgeMultiplier: number; isActive: boolean }>
  ) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ zone: DeliveryZone }>(
        `/api/admin/zones/${zoneId}`,
        { method: 'PUT', body: JSON.stringify(patch) },
        token
      );
      setZones((prev) => prev.map((z) => (z.id === zoneId ? res.zone : z)));
      showToast(lang === 'ar' ? 'تم تحديث المنطقة وتسعير الذروة!' : 'Zone updated!');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDeleteZone = async (zoneId: string) => {
    if (!token) return;
    try {
      await apiRequest(`/api/admin/zones/${zoneId}`, { method: 'DELETE' }, token);
      setZones((prev) => prev.filter((z) => z.id !== zoneId));
      showToast(lang === 'ar' ? 'تم حذف المنطقة' : 'Zone deleted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handlePayoutStatus = async (
    payoutId: string,
    status: DriverPayout['status']
  ) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ payout: DriverPayout }>(
        `/api/admin/payouts/${payoutId}`,
        { method: 'PATCH', body: JSON.stringify({ status }) },
        token
      );
      setPayouts((prev) => prev.map((p) => (p.id === payoutId ? res.payout : p)));
      loadAll();
      showToast(
        lang === 'ar' ? `تم تحديث حالة السحب إلى ${status}` : `Payout marked ${status}`
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAddAiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const res = await apiRequest<{ key: AIApiKeyRecord }>(
        '/api/admin/ai-keys',
        { method: 'POST', body: JSON.stringify(aiKeyForm) },
        token
      );
      setAiKeys((prev) => [...prev, res.key]);
      setAiKeyForm({
        label: '',
        provider: aiKeyForm.provider,
        apiKey: '',
        model: PROVIDER_MODEL_PRESETS[aiKeyForm.provider][0],
        priority: 1,
      });
      setCustomModelMode(false);
      loadAll();
      showToast(
        lang === 'ar'
          ? 'تمت إضافة مفتاح AI وتفعيله في الموزّع بنجاح!'
          : 'AI API Key added to load balancer!'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleToggleAiKey = async (
    id: string,
    patch: { isActive?: boolean; clearCooldown?: boolean; model?: string }
  ) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ key: AIApiKeyRecord }>(
        `/api/admin/ai-keys/${id}`,
        { method: 'PATCH', body: JSON.stringify(patch) },
        token
      );
      setAiKeys((prev) => prev.map((k) => (k.id === id ? res.key : k)));
      showToast(
        patch.model
          ? lang === 'ar'
            ? `تم تغيير الموديل إلى ${patch.model}`
            : `Switched model to ${patch.model}`
          : lang === 'ar'
          ? 'تم تحديث حالة المفتاح'
          : 'AI key updated'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDiscoverModels = async (target: 'form' | AIApiKeyRecord) => {
    if (!token) return;
    const targetId = target === 'form' ? 'form' : target.id;
    const payload =
      target === 'form'
        ? { provider: aiKeyForm.provider, apiKey: aiKeyForm.apiKey.trim() }
        : { provider: target.provider, keyId: target.id };

    if (target === 'form' && !aiKeyForm.apiKey.trim()) {
      showToast(
        lang === 'ar'
          ? 'أدخل مفتاح الـ API أولاً لجلب الموديلات المتاحة'
          : 'Enter API Key first to discover live models'
      );
      return;
    }

    setDiscoveringFor(targetId);
    try {
      const res = await apiRequest<{ models: string[] }>(
        '/api/admin/ai-keys/discover-models',
        { method: 'POST', body: JSON.stringify(payload) },
        token
      );
      setDiscoveredModels((prev) => ({ ...prev, [targetId]: res.models }));
      if (target === 'form' && res.models.length > 0) {
        setAiKeyForm((prev) => ({ ...prev, model: res.models[0] }));
        setCustomModelMode(false);
      }
      showToast(
        lang === 'ar'
          ? `✅ تم جلب ${res.models.length} موديل متاح من حسابك`
          : `✅ Found ${res.models.length} available models`
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setDiscoveringFor(null);
    }
  };

  const handleTestAiKey = async (id: string) => {
    if (!token) return;
    setTestingKeyId(id);
    try {
      const res = await apiRequest<{
        ok: boolean;
        latencyMs: number;
        message: string;
      }>(`/api/admin/ai-keys/${id}/test`, { method: 'POST' }, token);
      loadAll();
      showToast(
        res.ok
          ? lang === 'ar'
            ? `✅ الاتصال ناجح (${res.latencyMs}ms)`
            : `✅ Key healthy (${res.latencyMs}ms)`
          : `❌ ${res.message}`
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleDeleteAiKey = async (id: string) => {
    if (!token) return;
    try {
      await apiRequest(`/api/admin/ai-keys/${id}`, { method: 'DELETE' }, token);
      setAiKeys((prev) => prev.filter((k) => k.id !== id));
      showToast(lang === 'ar' ? 'تم حذف المفتاح' : 'AI key deleted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleTopUpDecision = async (
    id: string,
    status: 'approved' | 'rejected'
  ) => {
    if (!token) return;
    const adminNote =
      status === 'rejected'
        ? window.prompt(
            lang === 'ar' ? 'سبب الرفض (اختياري):' : 'Rejection reason (optional):'
          ) ?? ''
        : '';
    try {
      const res = await apiRequest<{ request: WalletTopUpRequest }>(
        `/api/admin/topups/${id}`,
        { method: 'PATCH', body: JSON.stringify({ status, adminNote }) },
        token
      );
      setTopupRequests((prev) =>
        prev.map((r) => (r.id === id ? res.request : r))
      );
      loadAll();
      showToast(
        status === 'approved'
          ? lang === 'ar'
            ? '✅ تم اعتماد الشحن وإضافة الرصيد لمحفظة العميل'
            : '✅ Top-up approved & wallet credited'
          : lang === 'ar'
          ? 'تم رفض طلب الشحن'
          : 'Top-up rejected'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSavePaymentConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const res = await apiRequest<{ config: PaymentReceivingConfig; secret?: string }>(
        '/api/admin/payment-config',
        { method: 'PUT', body: JSON.stringify(paymentConfigForm) },
        token
      );
      if (res.secret) {
        setInstapayWebhook((prev) => ({ ...prev, secret: res.secret! }));
      }
      showToast(
        lang === 'ar'
          ? 'تم حفظ بيانات إنستا باي وحسابات الاستلام'
          : 'InstaPay & payment receiving settings saved'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleRegenerateWebhookSecret = async () => {
    if (!token) return;
    try {
      const res = await apiRequest<{ secret: string }>(
        '/api/admin/payment-config',
        { method: 'PUT', body: JSON.stringify({ regenerateWebhookSecret: true }) },
        token
      );
      if (res.secret) {
        setInstapayWebhook((prev) => ({ ...prev, secret: res.secret }));
      }
      showToast(
        lang === 'ar' ? 'تم توليد مفتاح Webhook جديد' : 'Webhook secret rotated'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleOrderPaymentDecision = async (
    orderId: string,
    paymentStatus: 'paid' | 'unpaid'
  ) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/admin/orders/${orderId}/payment-status`,
        { method: 'PATCH', body: JSON.stringify({ paymentStatus }) },
        token
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      showToast(
        paymentStatus === 'paid'
          ? lang === 'ar'
            ? '✅ تم تأكيد دفع الطلب عبر إنستا باي'
            : '✅ Order InstaPay payment confirmed'
          : lang === 'ar'
          ? 'تم إرجاع حالة الدفع إلى غير مدفوع'
          : 'Order payment marked unpaid'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCreateMerchant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      await apiRequest(
        '/api/admin/merchants',
        { method: 'POST', body: JSON.stringify(merchantForm) },
        token
      );
      setMerchantForm({
        name: '',
        email: '',
        password: '',
        phone: '+2010',
        storeId: '',
      });
      showToast(
        lang === 'ar'
          ? 'تم إنشاء حساب التاجر بنجاح!'
          : 'Merchant account created!'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      await apiRequest(
        '/api/auth/me/password',
        { method: 'PUT', body: JSON.stringify(passwordForm) },
        token
      );
      setPasswordForm({ currentPassword: '', newPassword: '' });
      showToast(
        lang === 'ar'
          ? 'تم تحديث كلمة مرور الإدارة بنجاح!'
          : 'Admin password updated!'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handlePurgeDemoData = async () => {
    if (!token) return;
    const confirmed = window.confirm(
      lang === 'ar'
        ? 'هل أنت متأكد من حذف جميع المتاجر والمنتجات والعملاء والدليفري التجريبيين المتبقيين من النسخة القديمة؟'
        : 'Are you sure you want to delete all legacy demo stores, products, drivers, and customers?'
    );
    if (!confirmed) return;
    setPurgingDemo(true);
    try {
      await apiRequest('/api/admin/purge-demo', { method: 'POST' }, token);
      await loadAll();
      showToast(
        lang === 'ar'
          ? 'تم تنظيف جميع البيانات التجريبية بنجاح!'
          : 'Legacy demo data purged cleanly!'
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setPurgingDemo(false);
    }
  };

  const handleDownloadBackup = async () => {
    if (!token) return;
    try {
      const backup = await apiRequest<Record<string, unknown>>(
        '/api/admin/backup',
        {},
        token
      );
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `carto-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(
        lang === 'ar' ? 'تم تحميل النسخة الاحتياطية بنجاح!' : 'Backup downloaded!'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSyncPostgresNow = async () => {
    if (!token) return;
    try {
      const res = await apiRequest<{ ok: boolean }>(
        '/api/admin/backup/sync',
        { method: 'POST' },
        token
      );
      await loadAll();
      showToast(
        res.ok
          ? lang === 'ar'
            ? '✅ تمت مزامنة قاعدة البيانات مع PostgreSQL بنجاح'
            : '✅ Synced snapshot to PostgreSQL'
          : lang === 'ar'
          ? 'PostgreSQL غير مربوط بعد (أضف DATABASE_URL أولاً)'
          : 'PostgreSQL DATABASE_URL not configured yet'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !token) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiRequest<{ restoredRows: number; tablesRestored: number }>(
        '/api/admin/restore',
        { method: 'POST', body: JSON.stringify(parsed) },
        token
      );
      await loadAll();
      showToast(
        lang === 'ar'
          ? `✅ تمت استعادة ${res.restoredRows} سجل من ${res.tablesRestored} جدول!`
          : `✅ Restored ${res.restoredRows} rows across ${res.tablesRestored} tables!`
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const res = await apiRequest<{ promo: PromoCode }>(
        '/api/admin/promos',
        { method: 'POST', body: JSON.stringify(newPromo) },
        token
      );
      setPromos((prev) => [
        res.promo,
        ...prev.filter((p) => p.code !== res.promo.code),
      ]);
      setNewPromo({
        code: '',
        descriptionAr: '',
        descriptionEn: '',
        discountType: 'percent',
        value: 15,
        minOrder: 100,
        maxDiscount: 50,
      });
      showToast(lang === 'ar' ? 'تم إنشاء كود الخصم!' : 'Promo code created!');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    if (!q) return stores;
    return stores.filter(
      (s) =>
        s.nameAr.toLowerCase().includes(q) ||
        s.nameEn.toLowerCase().includes(q) ||
        s.addressAr.toLowerCase().includes(q)
    );
  }, [stores, storeSearch]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (productStoreFilter !== 'all' && p.storeId !== productStoreFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.nameAr.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        (p.storeNameAr ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, productSearch, productStoreFilter]);

  const filteredDrivers = useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.email.toLowerCase().includes(q) ||
        d.plateNumber.toLowerCase().includes(q)
    );
  }, [drivers, driverSearch]);

  const activeOrdersCount = useMemo(
    () => orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length,
    [orders]
  );

  const pendingTopUpsCount = useMemo(
    () => topupRequests.filter((r) => r.status === 'pending').length,
    [topupRequests]
  );

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter === 'active' && ['delivered', 'cancelled'].includes(o.status)) {
        return false;
      }
      if (orderStatusFilter === 'pending' && o.status !== 'pending' && o.status !== 'assigned') {
        return false;
      }
      if (orderStatusFilter === 'delivered' && o.status !== 'delivered') {
        return false;
      }
      if (orderStatusFilter === 'cancelled' && o.status !== 'cancelled') {
        return false;
      }
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        (o.storeNameAr ?? '').toLowerCase().includes(q) ||
        (o.storeNameEn ?? '').toLowerCase().includes(q) ||
        (o.customerName ?? '').toLowerCase().includes(q) ||
        (o.driverName ?? '').toLowerCase().includes(q)
      );
    });
  }, [orders, orderSearch, orderStatusFilter]);

  const { mapMarkers, activePolylines } = useMemo(() => {
    const markers: MapMarker[] = [];
    const lines: Array<Array<[number, number]>> = [];

    for (const s of stores) {
      markers.push({
        id: `store-${s.id}`,
        lat: s.lat,
        lng: s.lng,
        label: `${s.imageEmoji} ${lang === 'ar' ? s.nameAr : s.nameEn}`,
        emoji: s.imageEmoji,
        color: '#2563EB',
      });
    }

    for (const d of drivers) {
      markers.push({
        id: `driver-${d.userId}`,
        lat: d.lat,
        lng: d.lng,
        label: `${d.name} (${d.isOnline ? 'Online' : 'Offline'})`,
        emoji: VEHICLE_LABELS[d.vehicleType].emoji,
        color: d.isOnline ? (d.isAvailable ? '#10B981' : '#F59E0B') : '#64748B',
        pulse: d.isOnline && !d.isAvailable,
      });
    }

    for (const o of orders) {
      if (!['delivered', 'cancelled'].includes(o.status)) {
        markers.push({
          id: `order-${o.id}`,
          lat: o.deliveryLat,
          lng: o.deliveryLng,
          label: `📦 ${o.id} - ${o.deliveryAddress}`,
          emoji: '📍',
          color: '#EF4444',
        });
        if (o.routeGeometry && o.routeGeometry.length >= 2) {
          lines.push(o.routeGeometry);
        } else {
          const line: Array<[number, number]> = [];
          if (o.driverId) {
            const drv = drivers.find((d) => d.userId === o.driverId);
            if (drv) line.push([drv.lat, drv.lng]);
          }
          if (o.storeLat != null && o.storeLng != null) {
            line.push([o.storeLat, o.storeLng]);
          }
          line.push([o.deliveryLat, o.deliveryLng]);
          if (line.length >= 2) lines.push(line);
        }
      }
    }

    return { mapMarkers: markers, activePolylines: lines };
  }, [stores, drivers, orders, lang]);

  if (!token || !adminUser) {
    return (
      <div className="min-h-screen bg-[#0D132B] text-white relative overflow-hidden flex items-center justify-center p-4">
        <div className="pointer-events-none absolute -top-40 -start-32 w-[28rem] h-[28rem] bg-violet-600/30 rounded-full blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -end-32 w-[28rem] h-[28rem] bg-emerald-500/20 rounded-full blur-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:22px_22px]" />

        <div className="relative w-full max-w-md bg-slate-900/90 backdrop-blur-2xl border border-violet-400/25 rounded-[32px] p-8 space-y-5 shadow-[0_30px_80px_-15px_rgba(0,0,0,0.75)] animate-carto-up">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-violet-500 to-teal-400 p-0.5 shadow-lg">
                <img
                  src={`${import.meta.env.BASE_URL}logo.webp`}
                  alt="Carto Operations"
                  className="w-12 h-12 rounded-[14px] bg-white p-1 object-contain"
                />
              </div>
              <div>
                <h1 className="font-extrabold text-xl">Carto Ops</h1>
                <p className="text-xs text-violet-300 font-semibold">
                  {lang === 'ar' ? 'مركز عمليات السيرفر والأسطول' : 'Enterprise Dispatch & Control Room'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1 transition"
            >
              <Languages className="w-4 h-4 text-violet-300" />
              {lang === 'ar' ? 'EN' : 'عربي'}
            </button>
          </div>

          {authError && (
            <div className="p-3 rounded-2xl bg-rose-950/90 border border-rose-700 text-rose-200 text-xs font-bold">
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3">
            <input
              type="email"
              required
              placeholder={lang === 'ar' ? 'البريد الإلكتروني للإدارة' : 'Admin Email'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl bg-slate-800/90 border border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 transition"
            />
            <div className="relative">
              <input
                type={showAdminPassword ? 'text' : 'password'}
                required
                placeholder={lang === 'ar' ? 'كلمة المرور' : 'Password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full ps-4 pe-11 py-3 rounded-2xl bg-slate-800/90 border border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 transition"
              />
              <button
                type="button"
                onClick={() => setShowAdminPassword((v) => !v)}
                className="absolute top-1/2 -translate-y-1/2 end-3 p-1.5 text-slate-400 hover:text-white"
              >
                {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-violet-600 to-teal-600 hover:from-violet-500 hover:to-teal-500 font-extrabold text-sm shadow-lg transition active:scale-[0.99]"
            >
              {lang === 'ar' ? 'دخول غرفة العمليات' : 'Enter Control Room'}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-800">
            <InstallAppButton lang={lang} variant="auth" />
          </div>
        </div>
      </div>
    );
  }

  const navGroups: Array<{
    titleAr: string;
    titleEn: string;
    items: Array<{
      id: AdminTab;
      labelAr: string;
      labelEn: string;
      icon: typeof MapIcon;
      badge?: number;
      badgeCls?: string;
    }>;
  }> = [
    {
      titleAr: 'العمليات المباشرة',
      titleEn: 'Live Operations',
      items: [
        { id: 'overview', labelAr: 'الخريطة والمؤشرات', labelEn: 'Live Map & KPIs', icon: MapIcon },
        {
          id: 'orders',
          labelAr: 'الطلبات والتعيين',
          labelEn: 'Orders & Dispatch',
          icon: Package,
          badge: activeOrdersCount > 0 ? activeOrdersCount : undefined,
          badgeCls: 'bg-emerald-500 text-slate-950',
        },
      ],
    },
    {
      titleAr: 'الإدارة والأسطول',
      titleEn: 'Catalog & Fleet',
      items: [
        { id: 'stores', labelAr: `المتاجر (${stores.length})`, labelEn: `Stores (${stores.length})`, icon: StoreIcon },
        { id: 'products', labelAr: `الأصناف (${products.length})`, labelEn: `Products (${products.length})`, icon: ShoppingBag },
        { id: 'drivers', labelAr: `الدليفري (${drivers.length})`, labelEn: `Drivers (${drivers.length})`, icon: Truck },
        { id: 'zones', labelAr: `المناطق والذروة (${zones.length})`, labelEn: `Zones & Surge (${zones.length})`, icon: Zap },
      ],
    },
    {
      titleAr: 'المالية والتسعير',
      titleEn: 'Finance & Growth',
      items: [
        { id: 'accounting', labelAr: 'محرك الأسعار والتسويات', labelEn: 'Pricing & Settlements', icon: Calculator },
        { id: 'analytics', labelAr: 'التحليلات والمدفوعات', labelEn: 'Analytics & Payouts', icon: BarChart3 },
        { id: 'promos', labelAr: 'أكواد الخصم', labelEn: 'Promo Codes', icon: Tag },
      ],
    },
    {
      titleAr: 'النظام والذكاء',
      titleEn: 'System & AI',
      items: [
        {
          id: 'settings',
          labelAr: 'إعدادات AI والمحفظة',
          labelEn: 'AI & Wallet Settings',
          icon: Settings,
          badge: pendingTopUpsCount > 0 ? pendingTopUpsCount : undefined,
          badgeCls: 'bg-amber-400 text-slate-950',
        },
        { id: 'architecture', labelAr: 'البروتوكول والتوسع', labelEn: 'Protocol & Scale', icon: Layers },
      ],
    },
  ];

  const flatNavItems = navGroups.flatMap((g) => g.items);

  return (
    <div className="min-h-screen carto-admin-mesh flex flex-col lg:flex-row">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] bg-[#0D132B]/95 backdrop-blur-md text-white px-5 py-2.5 rounded-2xl shadow-2xl border border-violet-400/30 text-xs font-bold flex items-center gap-2 animate-carto-up">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* Desktop Enterprise Dark Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#0D132B] text-white border-e border-violet-500/20 lg:sticky lg:top-0 lg:h-screen">
        <div className="p-4 border-b border-white/10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-teal-400 p-0.5 shrink-0 shadow">
            <img
              src={`${import.meta.env.BASE_URL}logo.webp`}
              alt="Carto"
              className="w-full h-full rounded-[10px] bg-white p-0.5 object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="font-extrabold text-sm leading-tight truncate">Carto Ops</div>
            <div className="text-[10px] text-emerald-300 font-bold flex items-center gap-1 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
              <span>{lang === 'ar' ? 'نظام حي ومباشر' : 'Enterprise Live'}</span>
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-4">
          {navGroups.map((group) => (
            <div key={group.titleEn} className="space-y-1">
              <div className="px-2.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                {lang === 'ar' ? group.titleAr : group.titleEn}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-extrabold transition ${
                      active
                        ? 'bg-gradient-to-r from-violet-600 to-teal-600 text-white shadow-md'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{lang === 'ar' ? item.labelAr : item.labelEn}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                          item.badgeCls ?? 'bg-white/20 text-white'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-2 text-[11px]">
          <div className="rounded-xl bg-white/5 border border-white/10 p-2.5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">AI</span>
              <span className="font-bold text-emerald-300">{metrics?.aiProvider ?? 'local'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">{lang === 'ar' ? 'التخزين' : 'Storage'}</span>
              <span
                className={`font-bold ${
                  metrics?.persistence?.isPersistent ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {metrics?.persistence?.isPersistent ? 'postgres-sync ✓' : 'ephemeral !'}
              </span>
            </div>
          </div>
          <button
            onClick={() => {
              localStorage.removeItem('carto_admin_token');
              setToken(null);
              setAdminUser(null);
            }}
            className="w-full py-2 rounded-xl bg-rose-950/80 hover:bg-rose-900 text-rose-200 font-extrabold flex items-center justify-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            {lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-xl px-4 sm:px-6 py-3 border-b border-slate-200/90 shadow-sm">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={`${import.meta.env.BASE_URL}logo.webp`}
                alt="Carto"
                className="lg:hidden w-9 h-9 rounded-xl bg-white p-0.5 object-contain shadow border border-slate-200"
              />
              <div className="min-w-0">
                <h1 className="font-extrabold text-sm sm:text-base text-[#0D132B] truncate">
                  {(() => {
                    const activeMeta = flatNavItems.find((i) => i.id === tab);
                    return activeMeta
                      ? lang === 'ar'
                        ? activeMeta.labelAr
                        : activeMeta.labelEn
                      : 'Carto Operations';
                  })()}
                </h1>
                <p className="text-[11px] text-slate-500 hidden sm:block">
                  {lang === 'ar'
                    ? `متصل: ${metrics?.connectedSockets ?? 0} جهاز • كباتن أونلاين: ${metrics?.onlineDrivers ?? 0}`
                    : `Connected: ${metrics?.connectedSockets ?? 0} sockets • Online drivers: ${metrics?.onlineDrivers ?? 0}`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/merchant/"
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-extrabold flex items-center gap-1.5 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{lang === 'ar' ? 'بوابة المتاجر' : 'Merchant Portal'}</span>
              </a>
              <InstallAppButton lang={lang} variant="header" />
              <button
                onClick={loadAll}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
              </button>
              <button
                onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold"
              >
                {lang === 'ar' ? 'EN' : 'AR'}
              </button>
              <button
                onClick={() => {
                  localStorage.removeItem('carto_admin_token');
                  setToken(null);
                  setAdminUser(null);
                }}
                className="lg:hidden p-2 rounded-xl bg-rose-50 text-rose-700"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile/Tablet Horizontal Scroll Tab Strip */}
          <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2.5">
            {flatNavItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap flex items-center gap-1.5 border transition shrink-0 ${
                    active
                      ? 'bg-[#0D132B] text-white border-[#0D132B]'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? item.labelAr : item.labelEn}</span>
                  {item.badge !== undefined && (
                    <span className="px-1.5 rounded-full bg-emerald-400 text-slate-950 text-[10px]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </header>

        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-5 flex-1">

        {/* Persistence Warning Banner when running on ephemeral container storage */}
        {metrics?.persistence && !metrics.persistence.isPersistent && (
          <div className="bg-amber-50 border-2 border-amber-300 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <div className="space-y-1">
              <div className="font-extrabold text-xs sm:text-sm text-amber-950 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {lang === 'ar'
                    ? `تنبيه مهم: التخزين الحالي مؤقت (${metrics.persistence.dbPath}) وقد تُمسح البيانات عند إعادة النشر!`
                    : `Warning: Running on ephemeral storage (${metrics.persistence.dbPath}); redeploys may wipe data!`}
                </span>
              </div>
              <p className="text-[11px] text-amber-900">
                {lang === 'ar'
                  ? 'لحفظ بياناتك نهائياً بعد كل تحديث: أضف PostgreSQL في Railway (ينشئ متغير DATABASE_URL تلقائياً) أو اربط Volume على المسار /data وأزل DB_PATH=/tmp/carto.db.'
                  : 'To keep data across updates: attach a Railway PostgreSQL database (auto-sets DATABASE_URL) or mount a Volume at /data and remove DB_PATH=/tmp/carto.db.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold shrink-0"
            >
              {lang === 'ar' ? 'تحميل نسخة احتياطية الآن' : 'Download Backup Now'}
            </button>
          </div>
        )}

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <>
            {metrics && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  {
                    label: lang === 'ar' ? 'طلبات نشطة' : 'Active Orders',
                    value: metrics.activeOrders,
                    sub: `${metrics.totalOrders} total`,
                  },
                  {
                    label: lang === 'ar' ? 'دليفري متصل' : 'Online Drivers',
                    value: `${metrics.onlineDrivers}/${metrics.totalDrivers}`,
                    sub: `${metrics.availableDrivers} free`,
                  },
                  {
                    label: lang === 'ar' ? 'متاجر ومنتجات' : 'Stores / Items',
                    value: `${metrics.totalStores}`,
                    sub: `${metrics.totalProducts} products`,
                  },
                  {
                    label: lang === 'ar' ? 'إجمالي الإيراد' : 'Revenue',
                    value: `${metrics.totalRevenue}`,
                    sub: lang === 'ar' ? 'ج.م' : 'EGP',
                  },
                  {
                    label: lang === 'ar' ? 'متوسط مسافة التعيين' : 'Avg Dispatch Dist',
                    value: `${metrics.avgDispatchDistanceKm} km`,
                    sub: 'GPS Nearest',
                  },
                  {
                    label: lang === 'ar' ? 'اتصالات حية' : 'Live Sockets',
                    value: metrics.connectedSockets,
                    sub: `AI: ${metrics.aiProvider}`,
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="carto-ops-card bg-white rounded-2xl border border-slate-200/90 p-4"
                  >
                    <div className="text-[11px] font-bold text-slate-500">
                      {kpi.label}
                    </div>
                    <div className="text-xl font-extrabold text-[#0D132B] mt-1">
                      {kpi.value}
                    </div>
                    <div className="text-[11px] text-violet-600 font-bold mt-0.5">
                      {kpi.sub}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-9 bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-600" />
                    {lang === 'ar'
                      ? 'خريطة المسارات والعمليات الحية'
                      : 'Live Operations & Route Map'}
                  </h2>
                  <div className="flex items-center gap-3 text-[11px] font-bold text-slate-500">
                    <span>🔵 {lang === 'ar' ? 'متاجر' : 'Stores'}</span>
                    <span>🟢 {lang === 'ar' ? 'متاح' : 'Free'}</span>
                    <span>🟠 {lang === 'ar' ? 'في رحلة' : 'Busy'}</span>
                    <span>🔴 {lang === 'ar' ? 'توصيل نشط' : 'Active Dropoff'}</span>
                  </div>
                </div>
                <CartoMap
                  center={DEFAULT_CAIRO_CENTER}
                  markers={mapMarkers}
                  polylines={activePolylines}
                  heightClass="h-[430px]"
                />
              </div>

              <div className="lg:col-span-3 bg-slate-950 text-white rounded-3xl p-4 shadow-sm space-y-3">
                <h3 className="font-extrabold text-xs text-emerald-400 flex items-center gap-1.5">
                  <Radio className="w-4 h-4 animate-pulse" />
                  {lang === 'ar' ? 'البث المباشر للأحداث' : 'Live Event Stream'}
                </h3>
                <div className="space-y-2 max-h-[390px] overflow-y-auto text-[11px]">
                  {eventLogs.length === 0 ? (
                    <div className="text-slate-500 py-8 text-center">
                      {lang === 'ar'
                        ? 'في انتظار أحداث مباشرة من العملاء والسائقين...'
                        : 'Waiting for real-time socket events...'}
                    </div>
                  ) : (
                    eventLogs.map((ev) => (
                      <div
                        key={ev.id}
                        className="bg-slate-900 border border-slate-800 rounded-xl p-2"
                      >
                        <div className="text-[10px] text-slate-500">{ev.time}</div>
                        <div className="text-slate-200 font-semibold">{ev.text}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </>
        )}

        {/* ORDERS */}
        {tab === 'orders' && (
          <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4 overflow-x-auto animate-carto-up">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-extrabold text-base text-[#0D132B]">
                  {lang === 'ar'
                    ? 'مركز الطلبات والتوجيه الذكي'
                    : 'Orders & Smart Dispatch Center'}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {filteredOrders.length} / {orders.length}{' '}
                  {lang === 'ar' ? 'طلب معروض' : 'orders shown'}
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'ابحث برقم الطلب، المتجر، العميل...'
                      : 'Search ID, store, customer, driver...'
                  }
                  className="w-full ps-9 pe-8 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
                />
                {orderSearch && (
                  <button
                    type="button"
                    onClick={() => setOrderSearch('')}
                    className="absolute top-1/2 -translate-y-1/2 end-2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Status Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', ar: `الكل (${orders.length})`, en: `All (${orders.length})` },
                  { id: 'active', ar: `نشطة (${activeOrdersCount})`, en: `Active (${activeOrdersCount})` },
                  { id: 'pending', ar: 'بانتظار القبول', en: 'Pending / Assigned' },
                  { id: 'delivered', ar: 'مكتملة', en: 'Delivered' },
                  { id: 'cancelled', ar: 'ملغاة', en: 'Cancelled' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOrderStatusFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${
                    orderStatusFilter === f.id
                      ? 'bg-[#0D132B] text-white border-[#0D132B]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {lang === 'ar' ? f.ar : f.en}
                </button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm font-bold text-slate-500">
                  {lang === 'ar' ? 'لا توجد طلبات مطابقة للفلتر الحالي' : 'No matching orders found'}
                </p>
                {(orderSearch || orderStatusFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setOrderSearch('');
                      setOrderStatusFilter('all');
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-extrabold"
                  >
                    {lang === 'ar' ? 'إظهار الكل' : 'Reset Filters'}
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full text-xs text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-2 text-start">ID</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'المتجر' : 'Store'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'العميل' : 'Customer'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'الدليفري' : 'Driver'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'الإجمالي والدفع' : 'Total & Pay'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'إجراء' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((o) => {
                    const minsAgo = Math.max(
                      0,
                      Math.round((Date.now() - Date.parse(o.createdAt)) / 60000)
                    );
                    return (
                    <tr key={o.id} className="hover:bg-slate-50 transition">
                      <td className="py-3 px-2">
                        <div className="font-mono font-extrabold text-slate-900">{o.id}</div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3" />
                          <span>
                            {minsAgo < 60
                              ? `${minsAgo} ${lang === 'ar' ? 'د' : 'm'}`
                              : new Date(o.createdAt).toLocaleDateString()}
                          </span>
                          {o.routeDistanceKm != null && (
                            <span className="text-teal-700 font-bold">• {o.routeDistanceKm} km</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-2">
                        {lang === 'ar' ? o.storeNameAr : o.storeNameEn}
                      </td>
                      <td className="py-3 px-2">{o.customerName}</td>
                      <td className="py-3 px-2 font-semibold">{o.driverName ?? '-'}</td>
                      <td className="py-3 px-2">
                        <div className="font-bold">
                          {o.total} {lang === 'ar' ? 'ج.م' : 'EGP'}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[10px]">
                          <span className="uppercase font-extrabold text-slate-500">
                            {o.paymentMethod}
                          </span>
                          {o.paymentMethod === 'instapay' && (
                            <span
                              className={`px-1.5 py-0.5 rounded-full font-bold ${
                                o.paymentStatus === 'paid'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : o.paymentStatus === 'pending_verification'
                                  ? 'bg-amber-100 text-amber-800'
                                  : o.paymentStatus === 'refunded'
                                  ? 'bg-sky-100 text-sky-700'
                                  : 'bg-rose-100 text-rose-700'
                              }`}
                            >
                              {o.paymentStatus}
                            </span>
                          )}
                          {o.paymentReference && (
                            <span className="font-mono text-purple-700 font-bold">
                              ({o.paymentReference})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-2">
                        <span className="px-2 py-1 rounded-lg bg-slate-100 font-bold">
                          {lang === 'ar'
                            ? ORDER_STATUS_LABELS[o.status].ar
                            : ORDER_STATUS_LABELS[o.status].en}
                        </span>
                      </td>
                      <td className="py-3 px-2 flex flex-wrap items-center gap-1.5">
                        {o.paymentMethod === 'instapay' &&
                          o.paymentStatus !== 'paid' &&
                          o.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => handleOrderPaymentDecision(o.id, 'paid')}
                              className="px-2.5 py-1 rounded-lg bg-purple-700 hover:bg-purple-800 text-white font-bold"
                            >
                              {lang === 'ar' ? 'تأكيد InstaPay' : 'Confirm Paid'}
                            </button>
                          )}
                        <button
                          onClick={() => inspectOrder(o)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {lang === 'ar' ? 'تفاصيل' : 'Inspect'}
                        </button>
                        {!['delivered', 'cancelled'].includes(o.status) && (
                          <>
                            <select
                              value={o.driverId ?? ''}
                              onChange={(e) => handleReassign(o.id, e.target.value)}
                              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px]"
                            >
                              <option value="">
                                {lang === 'ar' ? 'تعيين...' : 'Assign...'}
                              </option>
                              {drivers.map((d) => (
                                <option key={d.userId} value={d.userId}>
                                  {d.name}
                                </option>
                              ))}
                            </select>
                            <button
                              onClick={() => handleCancelOrder(o.id)}
                              className="px-2 py-1 rounded-lg bg-rose-50 text-rose-600 font-bold"
                            >
                              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* STORES CRUD TAB */}
        {tab === 'stores' && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  type="text"
                  value={storeSearch}
                  onChange={(e) => setStoreSearch(e.target.value)}
                  placeholder={
                    lang === 'ar' ? 'ابحث في المتاجر...' : 'Search stores...'
                  }
                  className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <button
                onClick={openCreateStoreModal}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                {lang === 'ar' ? 'إضافة متجر جديد' : 'Add Store'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredStores.map((s) => (
                <div
                  key={s.id}
                  className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-slate-100 flex items-center justify-center text-2xl shrink-0">
                          {s.imageEmoji}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-extrabold text-sm text-slate-900 truncate">
                            {lang === 'ar' ? s.nameAr : s.nameEn}
                          </h3>
                          <p className="text-[11px] text-slate-500 truncate">
                            {STORE_CATEGORY_LABELS[s.category].emoji}{' '}
                            {lang === 'ar'
                              ? STORE_CATEGORY_LABELS[s.category].ar
                              : STORE_CATEGORY_LABELS[s.category].en}{' '}
                            • ⭐ {s.rating}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 ${
                          s.isOpen
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {s.isOpen
                          ? lang === 'ar'
                            ? 'مفتوح'
                            : 'Open'
                          : lang === 'ar'
                          ? 'مغلق'
                          : 'Closed'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      📍 {lang === 'ar' ? s.addressAr : s.addressEn}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      ⏱️ {s.prepMinutes}m • 🛵 {s.deliveryFeeBase} EGP • GPS:{' '}
                      {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      onClick={() => {
                        setProductStoreFilter(s.id);
                        setTab('products');
                      }}
                      className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold"
                    >
                      {lang === 'ar' ? 'الأصناف' : 'Items'}
                    </button>
                    <button
                      onClick={() => openEditStoreModal(s)}
                      className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold flex items-center gap-1"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'الموقع' : 'Map'}
                    </button>
                    <button
                      onClick={() => openEditStoreModal(s)}
                      className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'تعديل' : 'Edit'}
                    </button>
                    <button
                      onClick={() => handleDeleteStore(s)}
                      className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'حذف' : 'Delete'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PRODUCTS / ITEMS CRUD TAB */}
        {tab === 'products' && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder={
                      lang === 'ar' ? 'ابحث في الأصناف...' : 'Search products...'
                    }
                    className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <select
                  value={productStoreFilter}
                  onChange={(e) => setProductStoreFilter(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
                >
                  <option value="all">
                    {lang === 'ar' ? 'كل المتاجر' : 'All Stores'}
                  </option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {lang === 'ar' ? s.nameAr : s.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={openCreateProductModal}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                {lang === 'ar' ? 'إضافة صنف جديد' : 'Add Item'}
              </button>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm overflow-x-auto">
              <table className="w-full text-xs text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-2 text-start">
                      {lang === 'ar' ? 'الصنف' : 'Item'}
                    </th>
                    <th className="py-2.5 px-2 text-start">
                      {lang === 'ar' ? 'المتجر' : 'Store'}
                    </th>
                    <th className="py-2.5 px-2 text-start">
                      {lang === 'ar' ? 'السعر' : 'Price'}
                    </th>
                    <th className="py-2.5 px-2 text-start">
                      {lang === 'ar' ? 'الوزن' : 'Weight'}
                    </th>
                    <th className="py-2.5 px-2 text-start">
                      {lang === 'ar' ? 'الحالة' : 'Status'}
                    </th>
                    <th className="py-2.5 px-2 text-start">
                      {lang === 'ar' ? 'إجراءات' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xl">{p.imageEmoji}</span>
                          <div>
                            <div className="font-extrabold text-slate-900">
                              {lang === 'ar' ? p.nameAr : p.nameEn}
                              {p.popular ? ' 🔥' : ''}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {lang === 'ar' ? p.nameEn : p.nameAr}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-2 text-slate-600 font-semibold">
                        {lang === 'ar' ? p.storeNameAr : p.storeNameEn}
                      </td>
                      <td className="py-3 px-2 font-extrabold text-teal-700">
                        {p.price} {lang === 'ar' ? 'ج.م' : 'EGP'}
                      </td>
                      <td className="py-3 px-2 text-slate-500">{p.weightKg} kg</td>
                      <td className="py-3 px-2">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
                            p.isAvailable
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {p.isAvailable
                            ? lang === 'ar'
                              ? 'متاح'
                              : 'Available'
                            : lang === 'ar'
                            ? 'غير متاح'
                            : 'Unavailable'}
                        </span>
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => openEditProductModal(p)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            {lang === 'ar' ? 'تعديل' : 'Edit'}
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(p)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {lang === 'ar' ? 'حذف' : 'Delete'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* DRIVERS CRUD TAB */}
        {tab === 'drivers' && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  type="text"
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'ابحث بالاسم، البريد، أو رقم اللوحة...'
                      : 'Search drivers...'
                  }
                  className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <button
                onClick={openCreateDriverModal}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                {lang === 'ar' ? 'إضافة دليفري جديد' : 'Add Driver'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDrivers.map((d) => (
                <div
                  key={d.userId}
                  className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-sm text-slate-900">
                          {VEHICLE_LABELS[d.vehicleType].emoji} {d.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {d.email} • {d.phone}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-xl text-[10px] font-extrabold shrink-0 ${
                          d.isOnline
                            ? d.isAvailable
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {d.isOnline
                          ? d.isAvailable
                            ? lang === 'ar'
                              ? 'متاح'
                              : 'Free'
                            : lang === 'ar'
                            ? 'في رحلة'
                            : 'Busy'
                          : lang === 'ar'
                          ? 'غير متصل'
                          : 'Offline'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600">
                      🚗 {d.plateNumber} • ⭐ {d.rating} • {d.completedTrips}{' '}
                      {lang === 'ar' ? 'رحلة' : 'trips'} • {d.totalEarnings}{' '}
                      {lang === 'ar' ? 'ج.م' : 'EGP'}
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center gap-2">
                      <span>
                        GPS: {d.lat.toFixed(4)}, {d.lng.toFixed(4)}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          d.gpsSource === 'live'
                            ? 'bg-emerald-100 text-emerald-700'
                            : d.gpsSource === 'manual'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {d.gpsSource === 'live'
                          ? lang === 'ar'
                            ? '🟢 GPS مباشر'
                            : '🟢 Live GPS'
                          : d.gpsSource === 'manual'
                          ? lang === 'ar'
                            ? '🟡 يدوي'
                            : '🟡 Manual'
                          : lang === 'ar'
                          ? '⚪ مخزّن'
                          : '⚪ Stored'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      onClick={() => openEditDriverModal(d)}
                      className="flex-1 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold flex items-center justify-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'تعديل' : 'Edit'}
                    </button>
                    <button
                      onClick={() => handleDeleteDriver(d)}
                      className="flex-1 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-bold flex items-center justify-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'حذف' : 'Delete'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PROMOS */}
        {tab === 'promos' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3">
              <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <Tag className="w-4 h-4 text-amber-500" />
                {lang === 'ar' ? 'أكواد الخصم الفعالة' : 'Active Promo Codes'} ({promos.length})
              </h2>
              <div className="space-y-2.5">
                {promos.map((p) => (
                  <div
                    key={p.code}
                    className="border border-slate-200 rounded-2xl p-3 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-extrabold text-sm text-indigo-700">
                        🏷️ {p.code}
                      </div>
                      <div className="text-xs text-slate-600">
                        {lang === 'ar' ? p.descriptionAr : p.descriptionEn}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold">
                      {p.discountType} ({p.value})
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3">
              <h2 className="font-extrabold text-sm text-slate-900">
                {lang === 'ar' ? 'إنشاء كود خصم جديد' : 'Create Promo Code'}
              </h2>
              <form onSubmit={handleCreatePromo} className="space-y-2.5 text-xs">
                <input
                  required
                  placeholder="Code (e.g. RAMADAN25)"
                  value={newPromo.code}
                  onChange={(e) =>
                    setNewPromo({ ...newPromo, code: e.target.value.toUpperCase() })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 uppercase font-bold"
                />
                <input
                  required
                  placeholder={lang === 'ar' ? 'الوصف بالعربية' : 'Arabic Description'}
                  value={newPromo.descriptionAr}
                  onChange={(e) =>
                    setNewPromo({ ...newPromo, descriptionAr: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
                <input
                  required
                  placeholder={lang === 'ar' ? 'الوصف بالإنجليزية' : 'English Description'}
                  value={newPromo.descriptionEn}
                  onChange={(e) =>
                    setNewPromo({ ...newPromo, descriptionEn: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={newPromo.discountType}
                    onChange={(e) =>
                      setNewPromo({
                        ...newPromo,
                        discountType: e.target.value as 'percent' | 'fixed' | 'free_delivery',
                      })
                    }
                    className="px-2 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="percent">Percent %</option>
                    <option value="fixed">Fixed EGP</option>
                    <option value="free_delivery">Free Delivery</option>
                  </select>
                  <input
                    type="number"
                    placeholder="Value"
                    value={newPromo.value}
                    onChange={(e) =>
                      setNewPromo({ ...newPromo, value: Number(e.target.value) })
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    type="number"
                    placeholder="Min Order"
                    value={newPromo.minOrder}
                    onChange={(e) =>
                      setNewPromo({ ...newPromo, minOrder: Number(e.target.value) })
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                >
                  {lang === 'ar' ? 'حفظ الكود' : 'Save Promo'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* ZONES & SURGE PRICING TAB */}
        {tab === 'zones' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {zones.map((z) => (
                <div
                  key={z.id}
                  className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-sm text-slate-900">
                        {lang === 'ar' ? z.nameAr : z.nameEn}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {z.city} • {lang === 'ar' ? 'نطاق' : 'Radius'} {z.radiusKm} km
                      </div>
                    </div>
                    <button
                      onClick={() => handleUpdateZone(z.id, { isActive: !z.isActive })}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
                        z.isActive
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {z.isActive ? 'Active' : 'Paused'}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                      <Zap className="w-3.5 h-3.5 text-amber-500" />
                      {lang === 'ar' ? 'مضاعف الذروة:' : 'Surge Multiplier:'}{' '}
                      <span className="text-violet-700 font-extrabold">{z.surgeMultiplier}x</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1.0, 1.15, 1.25, 1.5].map((m) => (
                        <button
                          key={m}
                          onClick={() => handleUpdateZone(z.id, { surgeMultiplier: m })}
                          className={`py-1.5 rounded-xl text-[11px] font-extrabold border ${
                            z.surgeMultiplier === m
                              ? 'bg-[#111834] text-white border-[#111834]'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {m}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end pt-1 border-t border-slate-100">
                    <button
                      onClick={() => handleDeleteZone(z.id)}
                      className="text-rose-600 hover:underline text-[11px] font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'حذف' : 'Delete'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
              <h3 className="font-extrabold text-base text-slate-900">
                {lang === 'ar' ? 'إضافة منطقة تغطية جديدة' : 'Add New Coverage Zone'}
              </h3>
              <form onSubmit={handleCreateZone} className="space-y-2.5 text-xs">
                <input
                  required
                  placeholder={lang === 'ar' ? 'اسم المنطقة بالعربية' : 'Zone Name (AR)'}
                  value={newZone.nameAr}
                  onChange={(e) => setNewZone({ ...newZone, nameAr: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  required
                  placeholder={lang === 'ar' ? 'اسم المنطقة بالإنجليزية' : 'Zone Name (EN)'}
                  value={newZone.nameEn}
                  onChange={(e) => setNewZone({ ...newZone, nameEn: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="Lat"
                    value={newZone.centerLat}
                    onChange={(e) =>
                      setNewZone({ ...newZone, centerLat: Number(e.target.value) })
                    }
                    className="px-3 py-2.5 rounded-xl border border-slate-200"
                  />
                  <input
                    type="number"
                    step="0.0001"
                    placeholder="Lng"
                    value={newZone.centerLng}
                    onChange={(e) =>
                      setNewZone({ ...newZone, centerLng: Number(e.target.value) })
                    }
                    className="px-3 py-2.5 rounded-xl border border-slate-200"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.5"
                    placeholder={lang === 'ar' ? 'نطاق (كم)' : 'Radius (km)'}
                    value={newZone.radiusKm}
                    onChange={(e) =>
                      setNewZone({ ...newZone, radiusKm: Number(e.target.value) })
                    }
                    className="px-3 py-2.5 rounded-xl border border-slate-200"
                  />
                  <input
                    type="number"
                    step="0.05"
                    placeholder={lang === 'ar' ? 'ذروة (1.0 - 2.0)' : 'Surge (1.0)'}
                    value={newZone.surgeMultiplier}
                    onChange={(e) =>
                      setNewZone({ ...newZone, surgeMultiplier: Number(e.target.value) })
                    }
                    className="px-3 py-2.5 rounded-xl border border-slate-200"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold"
                >
                  {lang === 'ar' ? 'إنشاء المنطقة' : 'Create Zone'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* EXECUTIVE ANALYTICS & PAYOUTS TAB */}
        {tab === 'analytics' && (
          <div className="space-y-5">
            {analytics && (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    {
                      label: lang === 'ar' ? 'إجمالي الإيرادات' : 'Gross Revenue',
                      value: `${analytics.totalRevenue} EGP`,
                    },
                    {
                      label: lang === 'ar' ? 'سيولة المحافظ المتداولة' : 'Wallet Circulation',
                      value: `${analytics.totalWalletCirculation} EGP`,
                    },
                    {
                      label: lang === 'ar' ? 'طلبات سحب معلقة' : 'Pending Payouts',
                      value: `${analytics.pendingPayoutsCount} (${analytics.pendingPayoutsAmount} EGP)`,
                    },
                    {
                      label: lang === 'ar' ? 'المناطق النشطة' : 'Active Zones',
                      value: `${analytics.activeZonesCount}`,
                    },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm"
                    >
                      <div className="text-[11px] font-bold text-slate-500">{kpi.label}</div>
                      <div className="text-lg font-extrabold text-[#111834] mt-1">
                        {kpi.value}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
                    <h3 className="font-extrabold text-sm text-slate-900">
                      {lang === 'ar' ? 'المبيعات حسب المتجر' : 'Revenue by Store'}
                    </h3>
                    {analytics.revenueByStore.length === 0 ? (
                      <div className="text-xs text-slate-400">No store orders yet</div>
                    ) : (
                      analytics.revenueByStore.map((st) => {
                        const maxRev = Math.max(1, analytics.revenueByStore[0]?.revenue || 1);
                        return (
                          <div key={st.storeId} className="space-y-1 text-xs">
                            <div className="flex justify-between font-bold">
                              <span>{lang === 'ar' ? st.nameAr : st.nameEn}</span>
                              <span>
                                {st.revenue} EGP ({st.ordersCount})
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-violet-600 rounded-full"
                                style={{ width: `${Math.round((st.revenue / maxRev) * 100)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
                    <h3 className="font-extrabold text-sm text-slate-900">
                      {lang === 'ar' ? 'طرق الدفع وأكثر الأصناف مبيعاً' : 'Payments & Top Items'}
                    </h3>
                    <div className="grid grid-cols-3 gap-2">
                      {analytics.paymentBreakdown.map((p) => (
                        <div
                          key={p.method}
                          className="p-2.5 rounded-2xl bg-slate-50 border border-slate-100 text-xs"
                        >
                          <div className="font-bold uppercase text-violet-700">{p.method}</div>
                          <div className="font-extrabold text-slate-900">{p.revenue} EGP</div>
                          <div className="text-[10px] text-slate-500">{p.ordersCount} orders</div>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1.5 pt-2 border-t border-slate-100 text-xs">
                      {analytics.topProducts.map((tp) => (
                        <div key={tp.productId} className="flex justify-between font-bold">
                          <span>{lang === 'ar' ? tp.nameAr : tp.nameEn}</span>
                          <span className="text-emerald-700">
                            {tp.unitsSold}× • {tp.revenue} EGP
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
                <Wallet className="w-4 h-4 text-violet-600" />
                {lang === 'ar' ? 'طلبات سحب أرباح الكباتن' : 'Driver Payout Requests'}
              </div>
              {payouts.length === 0 ? (
                <div className="text-xs text-slate-400">
                  {lang === 'ar' ? 'لا توجد طلبات سحب حالياً' : 'No driver payout requests yet'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 text-start">ID</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'الكابتن' : 'Driver'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'الطريقة' : 'Method'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'الإجراء' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payouts.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 font-mono font-bold">{p.id}</td>
                          <td className="py-2.5 font-bold">{p.driverName ?? p.driverId}</td>
                          <td className="py-2.5 font-extrabold text-emerald-700">
                            {p.amount} EGP
                          </td>
                          <td className="py-2.5">{p.method}</td>
                          <td className="py-2.5 font-bold">{p.status}</td>
                          <td className="py-2.5">
                            <div className="flex gap-1.5">
                              {p.status !== 'paid' && (
                                <button
                                  onClick={() => handlePayoutStatus(p.id, 'paid')}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                                >
                                  {lang === 'ar' ? 'تم التحويل' : 'Mark Paid'}
                                </button>
                              )}
                              {p.status === 'pending' && (
                                <button
                                  onClick={() => handlePayoutStatus(p.id, 'rejected')}
                                  className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 font-bold"
                                >
                                  {lang === 'ar' ? 'رفض' : 'Reject'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* PRICING ENGINE, DRIVER LEDGER & WEEKLY/MONTHLY SETTLEMENTS */}
        {tab === 'accounting' && token && (
          <AccountingPricingPanel
            token={token}
            lang={lang}
            stores={stores}
            onNotify={showToast}
            refreshSignal={accountingRefreshTick}
          />
        )}

        {/* ARCHITECTURE */}
        {tab === 'architecture' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center gap-2 font-extrabold text-slate-900">
                <Bot className="w-5 h-5 text-indigo-600" />
                {lang === 'ar' ? 'محرك الذكاء الاصطناعي الهجين' : 'Hybrid AI Engine'}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {lang === 'ar'
                  ? 'يعمل النظام حالياً بالمحرك المحلي الذكي بدون مفاتيح خارجية، مع جاهزية كاملة للتبديل إلى Gemini أو OpenAI عبر ملف .env فقط.'
                  : 'Runs immediately using the Local Smart AI provider with zero external keys, and switches cleanly to Gemini or OpenAI via .env.'}
              </p>
              <div className="bg-slate-900 text-emerald-300 rounded-2xl p-3 text-xs font-mono space-y-1">
                <div>AI_PROVIDER={metrics?.aiProvider ?? 'local'}</div>
                <div>ACTIVE_AI_KEYS={metrics?.activeAiKeys ?? aiKeys.filter((k) => k.isActive).length}</div>
                <div>GEMINI_ENV={metrics?.geminiConfigured ? 'CONFIGURED' : 'not set'}</div>
                <div>GROQ_ENV={metrics?.groqConfigured ? 'CONFIGURED' : 'not set'}</div>
                <div>OPENAI_ENV={metrics?.openaiConfigured ? 'CONFIGURED' : 'not set'}</div>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center gap-2 font-extrabold text-slate-900">
                <Cpu className="w-5 h-5 text-emerald-600" />
                {lang === 'ar' ? 'بروتوكول التواصل والتوسع' : '3-Way Communication & Scale'}
              </div>
              <ul className="text-xs text-slate-600 space-y-2">
                <li className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>REST + JWT for CRUD, orders, GPS, promos & reviews</span>
                </li>
                <li className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>JWT-Authenticated Socket.IO Rooms (`customer:id`, `driver:id`, `admin`)</span>
                </li>
                <li className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Typed EventBus → Drop-in Redis Pub/Sub / Kafka for Phase 2</span>
                </li>
                <li className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>SQLite WAL 64MB Cache + Composite Indexes → Million-Row Ready</span>
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* PRODUCTION SETTINGS: MULTI-API AI POOL, REAL TOP-UPS, MERCHANTS & SECURITY */}
        {tab === 'settings' && (
          <div className="space-y-6">
            {/* 1. Multi-API AI Key Pool */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-violet-600" />
                    {lang === 'ar'
                      ? 'توزيع الأحمال وتعدد مفاتيح الذكاء الاصطناعي (Gemini / Groq / OpenAI)'
                      : 'Multi-API Load-Balanced AI Key Pool (Gemini / Groq / OpenAI)'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lang === 'ar'
                      ? 'أضف أكثر من مفتاح API لتخفيف الضغط وتبديل العمل تلقائياً عند بلوغ الحد الأقصى (Least-Loaded + Failover).'
                      : 'Add multiple keys across Gemini, Groq, and OpenAI. Requests automatically balance load and fail over on rate limits.'}
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-violet-50 text-violet-700 border border-violet-200 text-xs font-extrabold">
                  {aiKeys.filter((k) => k.isActive).length}{' '}
                  {lang === 'ar' ? 'مفاتيح نشطة' : 'Active Keys'}
                </span>
              </div>

              <form
                onSubmit={handleAddAiKey}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200 text-xs"
              >
                <select
                  value={aiKeyForm.provider}
                  onChange={(e) => {
                    const nextProv = e.target.value as AIProviderType;
                    setCustomModelMode(false);
                    setAiKeyForm({
                      ...aiKeyForm,
                      provider: nextProv,
                      model: PROVIDER_MODEL_PRESETS[nextProv][0],
                    });
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="groq">Groq Cloud (Llama / Qwen)</option>
                  <option value="openai">OpenAI</option>
                </select>
                <input
                  required
                  placeholder={lang === 'ar' ? 'اسم تعريفي (مثلاً Gemini #1)' : 'Label (e.g. Groq Key 1)'}
                  value={aiKeyForm.label}
                  onChange={(e) => setAiKeyForm({ ...aiKeyForm, label: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
                <input
                  required
                  type="password"
                  placeholder="API Key (AIza... / gsk_...)"
                  value={aiKeyForm.apiKey}
                  onChange={(e) => setAiKeyForm({ ...aiKeyForm, apiKey: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono"
                />
                <div className="lg:col-span-2 flex gap-1.5">
                  {customModelMode ? (
                    <input
                      placeholder={PROVIDER_MODEL_PRESETS[aiKeyForm.provider][0]}
                      value={aiKeyForm.model}
                      onChange={(e) => setAiKeyForm({ ...aiKeyForm, model: e.target.value })}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono"
                    />
                  ) : (
                    <select
                      value={aiKeyForm.model || PROVIDER_MODEL_PRESETS[aiKeyForm.provider][0]}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setCustomModelMode(true);
                          setAiKeyForm({ ...aiKeyForm, model: '' });
                        } else {
                          setAiKeyForm({ ...aiKeyForm, model: e.target.value });
                        }
                      }}
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-mono font-bold"
                    >
                      {Array.from(
                        new Set([
                          ...(discoveredModels.form ?? []),
                          ...PROVIDER_MODEL_PRESETS[aiKeyForm.provider],
                        ])
                      ).map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      <option value="__custom__">
                        {lang === 'ar' ? '✏️ كتابة موديل مخصص...' : '✏️ Custom model ID...'}
                      </option>
                    </select>
                  )}
                  <button
                    type="button"
                    disabled={discoveringFor === 'form'}
                    onClick={() => handleDiscoverModels('form')}
                    title={lang === 'ar' ? 'جلب الموديلات المتاحة من المفتاح' : 'Fetch live models'}
                    className="shrink-0 px-2.5 py-2 rounded-xl bg-sky-100 hover:bg-sky-200 text-sky-900 font-bold disabled:opacity-50"
                  >
                    {discoveringFor === 'form'
                      ? '...'
                      : lang === 'ar'
                      ? 'جلب المتاح'
                      : 'Fetch'}
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={99}
                    title={lang === 'ar' ? 'الأولوية' : 'Priority'}
                    value={aiKeyForm.priority}
                    onChange={(e) =>
                      setAiKeyForm({ ...aiKeyForm, priority: Number(e.target.value) || 1 })
                    }
                    className="w-16 px-2 py-2 rounded-xl border border-slate-200 bg-white text-center font-bold"
                  />
                  <button
                    type="submit"
                    className="flex-1 py-2 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {lang === 'ar' ? 'إضافة' : 'Add'}
                  </button>
                </div>
              </form>

              {aiKeys.length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center">
                  {lang === 'ar'
                    ? 'لا توجد مفاتيح مضافة بعد — يعمل المساعد الذكي حالياً بالمحرك المحلي المجاني.'
                    : 'No external API keys added yet — AI assistant runs using the built-in Local engine.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 text-start">{lang === 'ar' ? 'المزود' : 'Provider'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'الاسم' : 'Label'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'المفتاح' : 'Masked Key'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'الموديل' : 'Model'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'الاستخدام / الأخطاء' : 'Load / Errors'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                        <th className="py-2 text-start">{lang === 'ar' ? 'إجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {aiKeys.map((k) => {
                        const inCooldown =
                          k.cooldownUntil && new Date(k.cooldownUntil).getTime() > Date.now();
                        return (
                          <tr key={k.id}>
                            <td className="py-2.5 font-extrabold uppercase text-violet-700">
                              {k.provider} (P{k.priority})
                            </td>
                            <td className="py-2.5 font-bold">{k.label}</td>
                            <td className="py-2.5 font-mono text-slate-500">{k.maskedKey}</td>
                            <td className="py-2.5">
                              <div className="flex items-center gap-1">
                                <select
                                  value={k.model}
                                  onChange={(e) =>
                                    handleToggleAiKey(k.id, {
                                      model: e.target.value,
                                      clearCooldown: true,
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono text-[11px] font-bold text-slate-700 max-w-[180px]"
                                >
                                  {Array.from(
                                    new Set([
                                      k.model,
                                      ...(discoveredModels[k.id] ?? []),
                                      ...PROVIDER_MODEL_PRESETS[k.provider],
                                    ])
                                  ).map((m) => (
                                    <option key={m} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={discoveringFor === k.id}
                                  onClick={() => handleDiscoverModels(k)}
                                  title={
                                    lang === 'ar'
                                      ? 'تحديث قائمة الموديلات المتاحة لهذا المفتاح'
                                      : 'Fetch available models for this key'
                                  }
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold shrink-0"
                                >
                                  {discoveringFor === k.id ? '...' : '🔄'}
                                </button>
                              </div>
                            </td>
                            <td className="py-2.5">
                              <span className="font-bold text-emerald-700">{k.requestCount} req</span>
                              {' / '}
                              <span className="font-bold text-rose-600">{k.errorCount} err</span>
                              {k.lastError && (
                                <div
                                  dir="ltr"
                                  className="text-[11px] text-rose-600 mt-1 max-w-[280px] whitespace-normal break-words font-mono bg-rose-50 px-2 py-1 rounded-lg border border-rose-100"
                                >
                                  {k.lastError}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5">
                              {inCooldown ? (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                                  Cooldown
                                </span>
                              ) : k.isActive ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                  {lang === 'ar' ? 'نشط' : 'Active'}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 font-bold text-[10px]">
                                  {lang === 'ar' ? 'متوقف' : 'Paused'}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5">
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  disabled={testingKeyId === k.id}
                                  onClick={() => handleTestAiKey(k.id)}
                                  className="px-2.5 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-800 font-bold"
                                >
                                  {testingKeyId === k.id
                                    ? '...'
                                    : lang === 'ar'
                                    ? 'اختبار'
                                    : 'Test'}
                                </button>
                                {inCooldown && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleToggleAiKey(k.id, {
                                        isActive: true,
                                        clearCooldown: true,
                                      })
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold"
                                  >
                                    {lang === 'ar' ? 'فك التهدئة' : 'Reset'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleToggleAiKey(k.id, {
                                      isActive: !k.isActive,
                                      clearCooldown: Boolean(inCooldown),
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
                                >
                                  {k.isActive
                                    ? lang === 'ar'
                                      ? 'إيقاف'
                                      : 'Pause'
                                    : lang === 'ar'
                                    ? 'تفعيل'
                                    : 'Enable'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAiKey(k.id)}
                                  className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 2. Real-Money Wallet Top-Ups & Receiving Config */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-600" />
                  {lang === 'ar'
                    ? 'حسابات استلام شحن المحافظ'
                    : 'Payment Receiving Accounts'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {lang === 'ar'
                    ? 'تظهر هذه البيانات للعميل عند طلب شحن محفظته بتحويل فعلي (إنستاباي / فودافون كاش / بنك).'
                    : 'Displayed to customers submitting real transfer confirmations.'}
                </p>
                <form onSubmit={handleSavePaymentConfig} className="space-y-2.5 text-xs">
                  <input
                    placeholder={lang === 'ar' ? 'عنوان InstaPay (مثال: carto@instapay)' : 'InstaPay Handle (IPA)'}
                    value={paymentConfigForm.instapayHandle}
                    onChange={(e) =>
                      setPaymentConfigForm({
                        ...paymentConfigForm,
                        instapayHandle: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    placeholder={lang === 'ar' ? 'رابط دفع InstaPay المباشر (https://ipn.eg/...)' : 'InstaPay Link (https://ipn.eg/...)'}
                    value={paymentConfigForm.instapayLink}
                    onChange={(e) =>
                      setPaymentConfigForm({
                        ...paymentConfigForm,
                        instapayLink: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                  />
                  <input
                    placeholder={lang === 'ar' ? 'اسم المستلم الظاهر للعميل على إنستا باي' : 'InstaPay Receiver Display Name'}
                    value={paymentConfigForm.instapayReceiverName}
                    onChange={(e) =>
                      setPaymentConfigForm({
                        ...paymentConfigForm,
                        instapayReceiverName: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    placeholder={lang === 'ar' ? 'رقم فودافون كاش' : 'Vodafone Cash Number'}
                    value={paymentConfigForm.vodafoneCashNumber}
                    onChange={(e) =>
                      setPaymentConfigForm({
                        ...paymentConfigForm,
                        vodafoneCashNumber: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <textarea
                    rows={2}
                    placeholder={lang === 'ar' ? 'تفاصيل الحساب البنكي (IBAN / اسم الحساب)' : 'Bank Account / IBAN Info'}
                    value={paymentConfigForm.bankAccountInfo}
                    onChange={(e) =>
                      setPaymentConfigForm({
                        ...paymentConfigForm,
                        bankAccountInfo: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-slate-600 font-bold shrink-0">
                      {lang === 'ar' ? 'أقل مبلغ شحن:' : 'Min Top-Up (EGP):'}
                    </span>
                    <input
                      type="number"
                      min={5}
                      value={paymentConfigForm.minTopUpEgp}
                      onChange={(e) =>
                        setPaymentConfigForm({
                          ...paymentConfigForm,
                          minTopUpEgp: Number(e.target.value) || 20,
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold"
                  >
                    {lang === 'ar' ? 'حفظ حسابات الاستلام' : 'Save Receiving Config'}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                <h3 className="font-extrabold text-sm text-slate-900">
                  {lang === 'ar'
                    ? 'طلبات تأكيد شحن المحفظة الواردة'
                    : 'Incoming Wallet Top-Up Verification Requests'}
                </h3>
                {topupRequests.length === 0 ? (
                  <div className="text-xs text-slate-400 py-8 text-center">
                    {lang === 'ar'
                      ? 'لا توجد طلبات شحن محفظة حالياً'
                      : 'No top-up verification requests yet'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 text-start">{lang === 'ar' ? 'العميل' : 'Customer'}</th>
                          <th className="py-2 text-start">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
                          <th className="py-2 text-start">{lang === 'ar' ? 'الطريقة والمرجع' : 'Method & Ref'}</th>
                          <th className="py-2 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                          <th className="py-2 text-start">{lang === 'ar' ? 'الإجراء' : 'Action'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {topupRequests.map((req) => (
                          <tr key={req.id}>
                            <td className="py-2.5">
                              <div className="font-bold">{req.userName ?? req.userId}</div>
                              <div className="text-[10px] text-slate-400">
                                {req.senderInfo}
                              </div>
                            </td>
                            <td className="py-2.5 font-extrabold text-emerald-700">
                              {req.amount} EGP
                            </td>
                            <td className="py-2.5">
                              <div className="font-bold uppercase">{req.method}</div>
                              <div className="font-mono text-[11px] text-slate-600">
                                {req.referenceCode}
                              </div>
                            </td>
                            <td className="py-2.5">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  req.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : req.status === 'rejected'
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {req.status}
                              </span>
                            </td>
                            <td className="py-2.5">
                              {req.status === 'pending' && (
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleTopUpDecision(req.id, 'approved')}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                  >
                                    {lang === 'ar' ? 'اعتماد وشحن' : 'Approve'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleTopUpDecision(req.id, 'rejected')}
                                    className="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 font-bold"
                                  >
                                    {lang === 'ar' ? 'رفض' : 'Reject'}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* 2B. Automated InstaPay Notification Webhook & Incoming Receipts */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    {lang === 'ar'
                      ? 'Webhook التأكيد التلقائي لتحويلات InstaPay (اختياري)'
                      : 'InstaPay Auto-Verification Webhook (Optional)'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {lang === 'ar'
                      ? 'اربط أي تطبيق توجيه إشعارات/SMS من هاتف الاستلام (مثل MacroDroid / SMS Forwarder) ليؤكد الطلبات وشحن المحفظة تلقائياً.'
                      : 'Point your receiver phone notification/SMS forwarder to this endpoint for instant hands-free confirmation.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRegenerateWebhookSecret}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
                >
                  {lang === 'ar' ? 'تجديد المفتاح السري' : 'Rotate Secret'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-slate-900 text-emerald-300 rounded-2xl p-3 font-mono space-y-1.5 overflow-x-auto">
                  <div className="text-[10px] text-slate-400">POST Endpoint:</div>
                  <div className="select-all">{instapayWebhook.webhookUrl || '/api/webhooks/instapay'}</div>
                  <div className="text-[10px] text-slate-400 pt-1">Header x-instapay-secret:</div>
                  <div className="text-amber-300 select-all">{instapayWebhook.secret || 'loading...'}</div>
                </div>
                <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200 space-y-1.5">
                  <div className="font-extrabold text-slate-700">
                    {lang === 'ar' ? 'آخر إشعارات إنستا باي الواردة:' : 'Recent Incoming InstaPay Receipts:'}
                  </div>
                  {instapayWebhook.receipts.length === 0 ? (
                    <div className="text-slate-400 text-[11px]">
                      {lang === 'ar' ? 'لا توجد إشعارات Webhook مسجلة بعد.' : 'No automated receipts received yet.'}
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-24 overflow-y-auto">
                      {instapayWebhook.receipts.slice(0, 6).map((r) => (
                        <div key={r.id} className="flex items-center justify-between text-[11px] bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                          <span className="font-mono font-bold">{r.referenceCode} • {r.amount} EGP</span>
                          <span className={`font-bold ${r.status === 'matched' ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {r.matchedTarget ? `${r.status} (${r.matchedTarget})` : r.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 3. Provision Real Merchant + Change Password + Purge Legacy Demo */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <StoreIcon className="w-4 h-4 text-violet-600" />
                  {lang === 'ar' ? 'إنشاء حساب تاجر (بوابة المتاجر)' : 'Provision Merchant Account'}
                </h3>
                <form onSubmit={handleCreateMerchant} className="space-y-2.5 text-xs">
                  <select
                    required
                    value={merchantForm.storeId}
                    onChange={(e) =>
                      setMerchantForm({ ...merchantForm, storeId: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="">
                      {lang === 'ar' ? '-- اختر المتجر المرتبط --' : '-- Select Store --'}
                    </option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.imageEmoji} {lang === 'ar' ? s.nameAr : s.nameEn}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder={lang === 'ar' ? 'اسم مدير المتجر' : 'Manager Name'}
                    value={merchantForm.name}
                    onChange={(e) =>
                      setMerchantForm({ ...merchantForm, name: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    required
                    type="email"
                    placeholder={lang === 'ar' ? 'بريد الدخول' : 'Merchant Email'}
                    value={merchantForm.email}
                    onChange={(e) =>
                      setMerchantForm({ ...merchantForm, email: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    required
                    placeholder={lang === 'ar' ? 'رقم الهاتف' : 'Phone'}
                    value={merchantForm.phone}
                    onChange={(e) =>
                      setMerchantForm({ ...merchantForm, phone: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    required
                    type="password"
                    minLength={6}
                    placeholder={lang === 'ar' ? 'كلمة المرور' : 'Password (min 6)'}
                    value={merchantForm.password}
                    onChange={(e) =>
                      setMerchantForm({ ...merchantForm, password: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold"
                  >
                    {lang === 'ar' ? 'إنشاء حساب التاجر' : 'Create Merchant'}
                  </button>
                </form>
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-slate-700" />
                  {lang === 'ar' ? 'تغيير كلمة مرور الأدمن' : 'Change Admin Password'}
                </h3>
                <form onSubmit={handleChangeAdminPassword} className="space-y-2.5 text-xs">
                  <input
                    required
                    type="password"
                    placeholder={lang === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}
                    value={passwordForm.currentPassword}
                    onChange={(e) =>
                      setPasswordForm({
                        ...passwordForm,
                        currentPassword: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    required
                    type="password"
                    minLength={6}
                    placeholder={lang === 'ar' ? 'كلمة المرور الجديدة (6+ أحرف)' : 'New Password (6+ chars)'}
                    value={passwordForm.newPassword}
                    onChange={(e) =>
                      setPasswordForm({ ...passwordForm, newPassword: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold"
                  >
                    {lang === 'ar' ? 'تحديث كلمة المرور' : 'Update Password'}
                  </button>
                </form>
              </div>

              <div className="bg-rose-50 rounded-3xl border border-rose-200 p-5 space-y-3 flex flex-col justify-between">
                <div className="space-y-2">
                  <h3 className="font-extrabold text-sm text-rose-900 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    {lang === 'ar'
                      ? 'تنظيف البيانات التجريبية القديمة'
                      : 'Purge Legacy Demo Data'}
                  </h3>
                  <p className="text-xs text-rose-800 leading-relaxed">
                    {lang === 'ar'
                      ? 'استخدم هذا الزر لإزالة أي متاجر أو منتجات أو حسابات دليفري أو عملاء تجريبيين محفوظين في قاعدة البيانات من المرحلة التجريبية.'
                      : 'Safely delete any seeded demo stores, products, riders, and test customer accounts stored in your production database.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={purgingDemo}
                  onClick={handlePurgeDemoData}
                  className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs disabled:opacity-50"
                >
                  {purgingDemo
                    ? '...'
                    : lang === 'ar'
                    ? 'حذف كل البيانات التجريبية الآن'
                    : 'Purge All Demo Data'}
                </button>
              </div>
            </div>

            {/* 4. Database Persistence & One-Click Backup / Restore */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    {lang === 'ar'
                      ? 'حماية البيانات والنسخ الاحتياطي الدائم'
                      : 'Database Persistence & Backup / Restore'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {lang === 'ar'
                      ? 'الوضع الحالي: '
                      : 'Current mode: '}
                    <span className="font-mono font-bold text-slate-800">
                      {metrics?.persistence?.mode ?? 'unknown'} ({metrics?.persistence?.dbPath})
                    </span>
                    {metrics?.persistence?.lastSyncedAt && (
                      <span className="ms-2 text-emerald-700 font-bold">
                        • {lang === 'ar' ? 'آخر مزامنة:' : 'Last synced:'}{' '}
                        {new Date(metrics.persistence.lastSyncedAt).toLocaleString()}
                      </span>
                    )}
                  </p>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                    metrics?.persistence?.isPersistent
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {metrics?.persistence?.isPersistent
                    ? lang === 'ar'
                      ? '✅ محمي ودائم عبر التحديثات'
                      : '✅ Persistent Across Updates'
                    : lang === 'ar'
                    ? '⚠️ تخزين مؤقت (يُفقد عند التحديث)'
                    : '⚠️ Ephemeral Storage'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2.5 text-xs pt-1">
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold"
                >
                  {lang === 'ar' ? '⬇️ تحميل نسخة احتياطية كاملة (.json)' : '⬇️ Download Full Backup (.json)'}
                </button>
                {metrics?.persistence?.mode === 'postgres-sync' && (
                  <button
                    type="button"
                    onClick={handleSyncPostgresNow}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold"
                  >
                    {lang === 'ar' ? '🔄 مزامنة فورية مع PostgreSQL' : '🔄 Sync to PostgreSQL Now'}
                  </button>
                )}
                <label className="cursor-pointer px-4 py-2.5 rounded-xl bg-violet-100 hover:bg-violet-200 text-violet-900 font-extrabold inline-flex items-center">
                  <span>
                    {lang === 'ar' ? '⬆️ استعادة من ملف نسخة احتياطية' : '⬆️ Restore From Backup File'}
                  </span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={handleRestoreBackupFile}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Store Create / Edit Modal */}
      {storeModalOpen && (
        <div className="fixed inset-0 z-[1100] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-base text-slate-900">
                {editingStoreId
                  ? lang === 'ar'
                    ? 'تعديل بيانات المتجر'
                    : 'Edit Store'
                  : lang === 'ar'
                  ? 'إضافة متجر جديد'
                  : 'Create Store'}
              </h3>
              <button
                onClick={() => setStoreModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStore} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input
                  required={lang === 'ar'}
                  placeholder={lang === 'ar' ? 'اسم المتجر بالعربية' : 'Arabic Name'}
                  value={storeForm.nameAr}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, nameAr: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  required={lang === 'en'}
                  placeholder={lang === 'ar' ? 'اسم المتجر بالإنجليزية (اختياري)' : 'English Name'}
                  value={storeForm.nameEn}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, nameEn: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder={lang === 'ar' ? 'الوصف بالعربية' : 'Arabic Desc'}
                  value={storeForm.descriptionAr}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, descriptionAr: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  placeholder={lang === 'ar' ? 'الوصف بالإنجليزية' : 'English Desc'}
                  value={storeForm.descriptionEn}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, descriptionEn: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <select
                  value={storeForm.category}
                  onChange={(e) =>
                    setStoreForm({
                      ...storeForm,
                      category: e.target.value as StoreCategory,
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                >
                  {(Object.keys(STORE_CATEGORY_LABELS) as StoreCategory[]).map(
                    (cat) => (
                      <option key={cat} value={cat}>
                        {STORE_CATEGORY_LABELS[cat].emoji}{' '}
                        {lang === 'ar'
                          ? STORE_CATEGORY_LABELS[cat].ar
                          : STORE_CATEGORY_LABELS[cat].en}
                      </option>
                    )
                  )}
                </select>
                <input
                  placeholder="Emoji (🏪)"
                  value={storeForm.imageEmoji}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, imageEmoji: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 font-bold">
                  <input
                    type="checkbox"
                    checked={storeForm.isOpen}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, isOpen: e.target.checked })
                    }
                  />
                  {lang === 'ar' ? 'مفتوح للطلبات' : 'Open'}
                </label>
              </div>

              <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-800 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-indigo-600" />
                    {lang === 'ar'
                      ? 'تحديد موقع المتجر على الخريطة (حرّك الخريطة أو ابحث)'
                      : 'Pin Store Location on Map (Drag map or search)'}
                  </span>
                  <button
                    type="button"
                    onClick={handleDetectStoreGps}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {lang === 'ar' ? 'موقعي الحالي' : 'My GPS'}
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3" />
                  <input
                    type="text"
                    value={storeGeoQuery}
                    onChange={(e) => setStoreGeoQuery(e.target.value)}
                    placeholder={
                      lang === 'ar'
                        ? 'ابحث عن الشارع أو المنطقة لنقل الدبوس (مثال: المعادي، الزمالك)...'
                        : 'Search street or neighborhood to move pin...'
                    }
                    className="w-full ps-8 pe-8 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                  {storeGeoSearching && (
                    <Loader2 className="w-3.5 h-3.5 text-indigo-600 animate-spin absolute top-2.5 end-3" />
                  )}
                  {storeGeoResults.length > 0 && (
                    <div className="absolute z-[500] inset-x-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-44 overflow-y-auto divide-y divide-slate-100">
                      {storeGeoResults.map((item, idx) => (
                        <button
                          key={`${item.lat}-${item.lng}-${idx}`}
                          type="button"
                          onClick={() => {
                            const resolved = item.shortName || item.displayName;
                            setStoreForm((prev) => ({
                              ...prev,
                              lat: item.lat,
                              lng: item.lng,
                              addressAr:
                                lang === 'ar' || !prev.addressAr.trim() || prev.addressAr === 'وسط البلد، القاهرة'
                                  ? resolved
                                  : prev.addressAr,
                              addressEn:
                                lang === 'en' || !prev.addressEn.trim() || prev.addressEn === 'Downtown, Cairo'
                                  ? resolved
                                  : prev.addressEn,
                            }));
                            setStoreGeoQuery(item.shortName);
                            setStoreGeoResults([]);
                          }}
                          className="w-full text-start px-3 py-2 hover:bg-indigo-50 text-[11px]"
                        >
                          <div className="font-bold text-slate-900 truncate">
                            📍 {item.shortName}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {item.displayName}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <CartoMap
                  key={editingStoreId ?? 'new-store'}
                  center={{ lat: storeForm.lat, lng: storeForm.lng }}
                  markers={[]}
                  pickerMode={true}
                  pinEmoji={storeForm.imageEmoji || '🏪'}
                  pickerHint={
                    lang === 'ar'
                      ? 'انقر أو اسحب الخريطة لتثبيت موقع المتجر'
                      : 'Click or drag map to set store location'
                  }
                  onCenterChange={handleStorePinMove}
                  onSelectPoint={handleStorePinMove}
                  heightClass="h-56"
                />
                <div className="text-[10px] text-slate-500 flex justify-between">
                  <span>
                    {storeReversing
                      ? lang === 'ar'
                        ? 'جاري قراءة اسم الشارع...'
                        : 'Resolving address...'
                      : `GPS: ${storeForm.lat.toFixed(5)}, ${storeForm.lng.toFixed(5)}`}
                  </span>
                  <span className="text-indigo-600 font-bold">
                    {lang === 'ar' ? 'انقر أو اسحب الخريطة' : 'Click or drag map'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  required={lang === 'ar'}
                  placeholder={lang === 'ar' ? 'العنوان بالعربية' : 'Address AR'}
                  value={storeForm.addressAr}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, addressAr: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  required={lang === 'en'}
                  placeholder={lang === 'ar' ? 'العنوان بالإنجليزية (اختياري)' : 'Address EN'}
                  value={storeForm.addressEn}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, addressEn: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-4 gap-2">
                <input
                  type="number"
                  step="0.0001"
                  placeholder="Lat"
                  value={storeForm.lat}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, lat: Number(e.target.value) })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  type="number"
                  step="0.0001"
                  placeholder="Lng"
                  value={storeForm.lng}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, lng: Number(e.target.value) })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  type="number"
                  placeholder={lang === 'ar' ? 'تجهيز (د)' : 'Prep (m)'}
                  value={storeForm.prepMinutes}
                  onChange={(e) =>
                    setStoreForm({
                      ...storeForm,
                      prepMinutes: Number(e.target.value),
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  type="number"
                  placeholder={lang === 'ar' ? 'رسوم أساس' : 'Base Fee'}
                  value={storeForm.deliveryFeeBase}
                  onChange={(e) =>
                    setStoreForm({
                      ...storeForm,
                      deliveryFeeBase: Number(e.target.value),
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <input
                placeholder={lang === 'ar' ? 'رابط صورة الغلاف (اختياري)' : 'Cover Image URL (optional)'}
                value={storeForm.coverUrl}
                onChange={(e) =>
                  setStoreForm({ ...storeForm, coverUrl: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
              />

              <input
                placeholder={lang === 'ar' ? 'الوسوم مفصولة بفاصلة (مثال: grill, healthy, fast)' : 'Tags comma-separated'}
                value={storeForm.tagsText}
                onChange={(e) =>
                  setStoreForm({ ...storeForm, tagsText: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
              />

              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold"
              >
                {editingStoreId
                  ? lang === 'ar'
                    ? 'حفظ التعديلات'
                    : 'Save Changes'
                  : lang === 'ar'
                  ? 'إنشاء المتجر'
                  : 'Create Store'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Product Create / Edit Modal */}
      {productModalOpen && (
        <div className="fixed inset-0 z-[1100] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-base text-slate-900">
                {editingProductId
                  ? lang === 'ar'
                    ? 'تعديل بيانات الصنف'
                    : 'Edit Product'
                  : lang === 'ar'
                  ? 'إضافة صنف جديد'
                  : 'Add New Product'}
              </h3>
              <button
                onClick={() => setProductModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-3 text-xs">
              <select
                required
                value={productForm.storeId}
                onChange={(e) =>
                  setProductForm({ ...productForm, storeId: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold"
              >
                <option value="">
                  {lang === 'ar' ? 'اختر المتجر...' : 'Select Store...'}
                </option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {lang === 'ar' ? s.nameAr : s.nameEn}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder={lang === 'ar' ? 'اسم الصنف بالعربية' : 'Arabic Name'}
                  value={productForm.nameAr}
                  onChange={(e) =>
                    setProductForm({ ...productForm, nameAr: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  required
                  placeholder={lang === 'ar' ? 'اسم الصنف بالإنجليزية' : 'English Name'}
                  value={productForm.nameEn}
                  onChange={(e) =>
                    setProductForm({ ...productForm, nameEn: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder={lang === 'ar' ? 'الوصف بالعربية' : 'Arabic Desc'}
                  value={productForm.descriptionAr}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      descriptionAr: e.target.value,
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  placeholder={lang === 'ar' ? 'الوصف بالإنجليزية' : 'English Desc'}
                  value={productForm.descriptionEn}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      descriptionEn: e.target.value,
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  step="0.5"
                  required
                  placeholder={lang === 'ar' ? 'السعر (ج.م)' : 'Price'}
                  value={productForm.price}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      price: Number(e.target.value),
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200 font-bold"
                />
                <input
                  type="number"
                  step="0.05"
                  required
                  placeholder={lang === 'ar' ? 'الوزن (كجم)' : 'Weight (kg)'}
                  value={productForm.weightKg}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      weightKg: Number(e.target.value),
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  placeholder="Emoji (📦)"
                  value={productForm.imageEmoji}
                  onChange={(e) =>
                    setProductForm({
                      ...productForm,
                      imageEmoji: e.target.value,
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <input
                placeholder={lang === 'ar' ? 'رابط صورة الصنف (اختياري)' : 'Product Image URL (optional)'}
                value={productForm.imageUrl}
                onChange={(e) =>
                  setProductForm({ ...productForm, imageUrl: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
              />

              <input
                placeholder={lang === 'ar' ? 'الوسوم مفصولة بفاصلة (healthy, fast)' : 'Tags comma-separated'}
                value={productForm.tagsText}
                onChange={(e) =>
                  setProductForm({ ...productForm, tagsText: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
              />

              <div className="flex gap-4">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={productForm.isAvailable}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        isAvailable: e.target.checked,
                      })
                    }
                  />
                  {lang === 'ar' ? 'متاح للطلب' : 'Available'}
                </label>
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={productForm.popular}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        popular: e.target.checked,
                      })
                    }
                  />
                  {lang === 'ar' ? 'مميز (الأكثر طلباً)' : 'Popular'}
                </label>
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold"
              >
                {editingProductId
                  ? lang === 'ar'
                    ? 'حفظ تعديل الصنف'
                    : 'Save Product'
                  : lang === 'ar'
                  ? 'إضافة الصنف'
                  : 'Create Product'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Driver Create / Edit Modal */}
      {driverModalOpen && (
        <div className="fixed inset-0 z-[1100] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-base text-slate-900">
                {editingDriverId
                  ? lang === 'ar'
                    ? 'تعديل بيانات الدليفري'
                    : 'Edit Driver'
                  : lang === 'ar'
                  ? 'إضافة دليفري جديد'
                  : 'Add New Driver'}
              </h3>
              <button
                onClick={() => setDriverModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDriver} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder={lang === 'ar' ? 'اسم الدليفري' : 'Driver Name'}
                  value={driverForm.name}
                  onChange={(e) =>
                    setDriverForm({ ...driverForm, name: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  required
                  placeholder={lang === 'ar' ? 'رقم الهاتف' : 'Phone'}
                  value={driverForm.phone}
                  onChange={(e) =>
                    setDriverForm({ ...driverForm, phone: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="email"
                  required
                  placeholder={lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                  value={driverForm.email}
                  onChange={(e) =>
                    setDriverForm({ ...driverForm, email: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  type="password"
                  required={!editingDriverId}
                  placeholder={
                    editingDriverId
                      ? lang === 'ar'
                        ? 'كلمة مرور جديدة (اختياري)'
                        : 'New Password (optional)'
                      : lang === 'ar'
                      ? 'كلمة المرور'
                      : 'Password'
                  }
                  value={driverForm.password}
                  onChange={(e) =>
                    setDriverForm({ ...driverForm, password: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={driverForm.vehicleType}
                  onChange={(e) =>
                    setDriverForm({
                      ...driverForm,
                      vehicleType: e.target.value as VehicleType,
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200 font-bold"
                >
                  {(['motorcycle', 'car', 'bicycle'] as const).map((v) => (
                    <option key={v} value={v}>
                      {VEHICLE_LABELS[v].emoji}{' '}
                      {lang === 'ar' ? VEHICLE_LABELS[v].ar : VEHICLE_LABELS[v].en}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder={lang === 'ar' ? 'رقم اللوحة' : 'Plate Number'}
                  value={driverForm.plateNumber}
                  onChange={(e) =>
                    setDriverForm({
                      ...driverForm,
                      plateNumber: e.target.value,
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  {lang === 'ar'
                    ? 'حدد موقع الدليفري على الخريطة (اسحب أو انقر)'
                    : 'Pin Driver GPS Location on Map'}
                </div>
                <CartoMap
                  key={editingDriverId ?? 'new-driver'}
                  center={{ lat: driverForm.lat, lng: driverForm.lng }}
                  markers={[]}
                  pickerMode={true}
                  pinEmoji={VEHICLE_LABELS[driverForm.vehicleType].emoji}
                  pickerHint={
                    lang === 'ar'
                      ? 'انقر أو اسحب الخريطة لتثبيت موقع الدليفري'
                      : 'Click or drag map to set driver GPS'
                  }
                  onCenterChange={(lat, lng) =>
                    setDriverForm((prev) => ({ ...prev, lat, lng }))
                  }
                  onSelectPoint={(lat, lng) =>
                    setDriverForm((prev) => ({ ...prev, lat, lng }))
                  }
                  heightClass="h-44"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.0001"
                  placeholder="Lat"
                  value={driverForm.lat}
                  onChange={(e) =>
                    setDriverForm({ ...driverForm, lat: Number(e.target.value) })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
                <input
                  type="number"
                  step="0.0001"
                  placeholder="Lng"
                  value={driverForm.lng}
                  onChange={(e) =>
                    setDriverForm({ ...driverForm, lng: Number(e.target.value) })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200"
                />
              </div>

              <div className="flex gap-4">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={driverForm.isOnline}
                    onChange={(e) =>
                      setDriverForm({
                        ...driverForm,
                        isOnline: e.target.checked,
                      })
                    }
                  />
                  {lang === 'ar' ? 'متصل (Online)' : 'Online'}
                </label>
                {editingDriverId && (
                  <label className="flex items-center gap-2 font-bold">
                    <input
                      type="checkbox"
                      checked={driverForm.isAvailable}
                      onChange={(e) =>
                        setDriverForm({
                          ...driverForm,
                          isAvailable: e.target.checked,
                        })
                      }
                    />
                    {lang === 'ar' ? 'متاح لاستلام طلبات' : 'Available'}
                  </label>
                )}
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold"
              >
                {editingDriverId
                  ? lang === 'ar'
                    ? 'حفظ تعديلات الدليفري'
                    : 'Save Driver'
                  : lang === 'ar'
                  ? 'إضافة الدليفري'
                  : 'Create Driver'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Order Inspector Modal */}
      {inspectedOrder && (
        <div className="fixed inset-0 z-[1100] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl max-h-[88vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  {inspectedOrder.id} —{' '}
                  {lang === 'ar'
                    ? inspectedOrder.storeNameAr
                    : inspectedOrder.storeNameEn}
                </h3>
                <p className="text-xs text-slate-500">
                  {inspectedOrder.customerName} • {inspectedOrder.deliveryAddress}
                </p>
              </div>
              <button
                onClick={() => setInspectedOrder(null)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectedOrder.deliveryDetails && (
              <div className="bg-slate-50 rounded-2xl p-3 text-xs font-bold text-slate-700">
                🏢{' '}
                {[
                  inspectedOrder.deliveryDetails.building
                    ? `Bldg ${inspectedOrder.deliveryDetails.building}`
                    : '',
                  inspectedOrder.deliveryDetails.floor
                    ? `Floor ${inspectedOrder.deliveryDetails.floor}`
                    : '',
                  inspectedOrder.deliveryDetails.apartment
                    ? `Apt ${inspectedOrder.deliveryDetails.apartment}`
                    : '',
                  inspectedOrder.deliveryDetails.landmark || '',
                ]
                  .filter(Boolean)
                  .join(' • ')}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="font-extrabold text-xs text-slate-700">
                {lang === 'ar'
                  ? 'ترتيب السائقين الأقرب حسب معادلة الذكاء المكاني:'
                  : 'Nearest-Driver Candidates Leaderboard:'}
              </h4>
              {orderCandidates.length === 0 ? (
                <div className="text-xs text-slate-400">No free candidates</div>
              ) : (
                <div className="space-y-1.5">
                  {orderCandidates.map((c, idx) => (
                    <div
                      key={c.driverId}
                      className="flex items-center justify-between bg-slate-50 rounded-xl p-2.5 text-xs border border-slate-200"
                    >
                      <div>
                        <span className="font-extrabold">
                          #{idx + 1} {c.name}
                        </span>{' '}
                        • {VEHICLE_LABELS[c.vehicleType].emoji} • ⭐ {c.rating}
                        <div className="text-[11px] text-slate-500">
                          To store: {c.distanceToStoreKm} km • Total trip: {c.totalTripKm} km • Score: {c.score}
                        </div>
                      </div>
                      <button
                        onClick={() => handleReassign(inspectedOrder.id, c.driverId)}
                        className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-bold text-[11px]"
                      >
                        {lang === 'ar' ? 'تعيين' : 'Assign'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="font-extrabold text-xs text-slate-700 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-indigo-600" />
                {lang === 'ar' ? 'محادثة العميل والكابتن:' : 'Order Chat Transcript:'}
              </h4>
              {orderMessages.length === 0 ? (
                <div className="text-xs text-slate-400">No messages yet</div>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto bg-slate-50 p-3 rounded-2xl">
                  {orderMessages.map((m) => (
                    <div key={m.id} className="text-xs">
                      <span className="font-extrabold">{m.senderName}:</span>{' '}
                      <span>{m.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
