import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Eye,
  Languages,
  Layers,
  LogOut,
  Map as MapIcon,
  MessageSquare,
  Package,
  Plus,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store as StoreIcon,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import {
  DEFAULT_CAIRO_CENTER,
  ORDER_STATUS_LABELS,
  STORE_CATEGORY_LABELS,
  VEHICLE_LABELS,
  type DriverMatchCandidate,
  type DriverProfile,
  type LanguageCode,
  type Order,
  type OrderMessage,
  type PromoCode,
  type Store,
  type StoreCategory,
  type SystemMetrics,
  type UserProfile,
} from '@carto/shared';
import { apiRequest } from './api';
import { CartoMap, type MapMarker } from './components/CartoMap';

type AdminTab = 'overview' | 'orders' | 'fleet' | 'promos' | 'architecture';
const SOCKET_URL = import.meta.env.VITE_API_URL ?? '';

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

  const [email, setEmail] = useState('admin@carto.app');
  const [password, setPassword] = useState('carto123');
  const [authError, setAuthError] = useState('');

  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [drivers, setDrivers] = useState<DriverProfile[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [eventLogs, setEventLogs] = useState<LiveEventLog[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  // Order Inspector Modal
  const [inspectedOrder, setInspectedOrder] = useState<Order | null>(null);
  const [orderCandidates, setOrderCandidates] = useState<DriverMatchCandidate[]>([]);
  const [orderMessages, setOrderMessages] = useState<OrderMessage[]>([]);

  const [newStore, setNewStore] = useState({
    nameAr: '',
    nameEn: '',
    category: 'restaurant' as StoreCategory,
    addressAr: 'وسط البلد، القاهرة',
    addressEn: 'Downtown, Cairo',
    lat: DEFAULT_CAIRO_CENTER.lat + 0.004,
    lng: DEFAULT_CAIRO_CENTER.lng - 0.004,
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
    }, 3000);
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
      const [meRes, metricsRes, ordersRes, driversRes, storesRes, promosRes] =
        await Promise.all([
          apiRequest<{ user: UserProfile }>('/api/auth/me', {}, token),
          apiRequest<{ metrics: SystemMetrics }>('/api/admin/metrics', {}, token),
          apiRequest<{ orders: Order[] }>('/api/orders', {}, token),
          apiRequest<{ drivers: DriverProfile[] }>('/api/geo/drivers', {}, token),
          apiRequest<{ stores: Store[] }>('/api/stores', {}, token),
          apiRequest<{ promos: PromoCode[] }>('/api/promos?all=true', {}, token),
        ]);
      setAdminUser(meRes.user);
      setMetrics(metricsRes.metrics);
      setOrders(ordersRes.orders);
      setDrivers(driversRes.drivers);
      setStores(storesRes.stores);
      setPromos(promosRes.promos);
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
    if (!adminUser || !token) return;
    const socket = io(SOCKET_URL || window.location.origin, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => {
      socket.emit('join:admin');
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
      setDrivers((prev) =>
        prev.map((d) => (d.userId === updated.userId ? updated : d))
      );
      pushEvent(
        `🛵 ${updated.name} is ${updated.isOnline ? 'Online' : 'Offline'}`
      );
    });

    return () => {
      socket.disconnect();
    };
  }, [adminUser, token, loadAll, pushEvent]);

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

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const res = await apiRequest<{ store: Store }>(
        '/api/admin/stores',
        { method: 'POST', body: JSON.stringify(newStore) },
        token
      );
      setStores((prev) => [res.store, ...prev]);
      setNewStore({ ...newStore, nameAr: '', nameEn: '' });
      loadAll();
      showToast(lang === 'ar' ? 'تمت إضافة المتجر بنجاح!' : 'Store added!');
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

    return { mapMarkers: markers, activePolylines: lines };
  }, [stores, drivers, orders, lang]);

  if (!token || !adminUser) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-indigo-500 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h1 className="font-extrabold text-xl">Carto Operations</h1>
                <p className="text-xs text-slate-400">
                  {lang === 'ar' ? 'غرفة عمليات السيرفر والأسطول' : 'Server & Fleet Control Room'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="px-3 py-1.5 rounded-xl bg-slate-800 text-xs font-bold flex items-center gap-1"
            >
              <Languages className="w-4 h-4" />
              {lang === 'ar' ? 'EN' : 'عربي'}
            </button>
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-rose-950 border border-rose-800 text-rose-200 text-xs">
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-sm"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-sm"
            />
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 font-extrabold text-sm"
            >
              {lang === 'ar' ? 'دخول غرفة العمليات' : 'Enter Control Room'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      <header className="bg-slate-950 text-white px-6 py-3.5 border-b border-slate-800">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500 flex items-center justify-center shadow">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-extrabold text-base">
                Carto Operations Control Room
              </h1>
              <p className="text-[11px] text-slate-400">
                Real-time Socket.IO Telemetry • AI Provider:{' '}
                <span className="text-emerald-400 font-bold">
                  {metrics?.aiProvider ?? 'local'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={loadAll}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {lang === 'ar' ? 'تحديث' : 'Refresh'}
            </button>
            <button
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold"
            >
              {lang === 'ar' ? 'EN' : 'AR'}
            </button>
            <button
              onClick={() => {
                localStorage.removeItem('carto_admin_token');
                setToken(null);
                setAdminUser(null);
              }}
              className="p-2 rounded-xl bg-rose-950 text-rose-300"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-5 flex-1">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'overview', labelAr: 'الخريطة الحية والمؤشرات', labelEn: 'Live Map & KPIs', icon: MapIcon },
              { id: 'orders', labelAr: 'الطلبات وفحص التعيين', labelEn: 'Orders & Dispatch', icon: Package },
              { id: 'fleet', labelAr: 'الأسطول والمتاجر', labelEn: 'Fleet & Stores', icon: Truck },
              { id: 'promos', labelAr: 'أكواد الخصم', labelEn: 'Promo Codes', icon: Tag },
              { id: 'architecture', labelAr: 'البروتوكول والتوسع', labelEn: 'Protocol & Scale', icon: Layers },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`px-4 py-2 rounded-2xl text-xs font-extrabold flex items-center gap-2 border transition ${
                  tab === item.id
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                {lang === 'ar' ? item.labelAr : item.labelEn}
              </button>
            );
          })}
        </div>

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
                    className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm"
                  >
                    <div className="text-[11px] font-bold text-slate-500">
                      {kpi.label}
                    </div>
                    <div className="text-xl font-extrabold text-slate-900 mt-1">
                      {kpi.value}
                    </div>
                    <div className="text-[11px] text-indigo-600 font-semibold mt-0.5">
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

        {tab === 'orders' && (
          <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm overflow-x-auto">
            <h2 className="font-extrabold text-base text-slate-900 mb-3">
              {lang === 'ar'
                ? 'مركز الطلبات والتوجيه الذكي'
                : 'Orders & Smart Dispatch Center'}
            </h2>
            {orders.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                {lang === 'ar' ? 'لا توجد طلبات مسجلة حالياً' : 'No orders yet'}
              </p>
            ) : (
              <table className="w-full text-xs text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-2 text-start">ID</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'المتجر' : 'Store'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'العميل' : 'Customer'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'الدليفري' : 'Driver'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'الإجمالي' : 'Total'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                    <th className="py-2.5 px-2 text-start">{lang === 'ar' ? 'إجراء' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50">
                      <td className="py-3 px-2 font-bold">{o.id}</td>
                      <td className="py-3 px-2">
                        {lang === 'ar' ? o.storeNameAr : o.storeNameEn}
                      </td>
                      <td className="py-3 px-2">{o.customerName}</td>
                      <td className="py-3 px-2 font-semibold">{o.driverName ?? '-'}</td>
                      <td className="py-3 px-2 font-bold">
                        {o.total} {lang === 'ar' ? 'ج.م' : 'EGP'}
                      </td>
                      <td className="py-3 px-2">
                        <span className="px-2 py-1 rounded-lg bg-slate-100 font-bold">
                          {lang === 'ar'
                            ? ORDER_STATUS_LABELS[o.status].ar
                            : ORDER_STATUS_LABELS[o.status].en}
                        </span>
                      </td>
                      <td className="py-3 px-2 flex items-center gap-2">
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
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'fleet' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3">
              <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <Truck className="w-4 h-4 text-emerald-600" />
                {lang === 'ar' ? 'أسطول التوصيل' : 'Delivery Fleet'} ({drivers.length})
              </h2>
              <div className="space-y-2.5">
                {drivers.map((d) => (
                  <div
                    key={d.userId}
                    className="border border-slate-200 rounded-2xl p-3 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-extrabold text-sm">
                        {VEHICLE_LABELS[d.vehicleType].emoji} {d.name}
                      </div>
                      <div className="text-xs text-slate-500">
                        {d.plateNumber} • {d.completedTrips} trips • {d.totalEarnings} EGP • ⭐ {d.rating}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        GPS: {d.lat.toFixed(4)}, {d.lng.toFixed(4)}
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-xl text-xs font-bold ${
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
                ))}
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-4">
              <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <StoreIcon className="w-4 h-4 text-indigo-600" />
                {lang === 'ar' ? 'إضافة متجر جديد' : 'Add New Store'}
              </h2>
              <form onSubmit={handleCreateStore} className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    placeholder={lang === 'ar' ? 'الاسم بالعربية' : 'Arabic Name'}
                    value={newStore.nameAr}
                    onChange={(e) =>
                      setNewStore({ ...newStore, nameAr: e.target.value })
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    required
                    placeholder={lang === 'ar' ? 'الاسم بالإنجليزية' : 'English Name'}
                    value={newStore.nameEn}
                    onChange={(e) =>
                      setNewStore({ ...newStore, nameEn: e.target.value })
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <select
                  value={newStore.category}
                  onChange={(e) =>
                    setNewStore({
                      ...newStore,
                      category: e.target.value as StoreCategory,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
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
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.0001"
                    value={newStore.lat}
                    onChange={(e) =>
                      setNewStore({ ...newStore, lat: Number(e.target.value) })
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    type="number"
                    step="0.0001"
                    value={newStore.lng}
                    onChange={(e) =>
                      setNewStore({ ...newStore, lng: Number(e.target.value) })
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  {lang === 'ar' ? 'إضافة المتجر' : 'Create Store'}
                </button>
              </form>
            </div>
          </div>
        )}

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
                <div>GEMINI_API_KEY={metrics?.geminiConfigured ? 'CONFIGURED' : 'not set'}</div>
                <div>OPENAI_API_KEY={metrics?.openaiConfigured ? 'CONFIGURED' : 'not set'}</div>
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
                  <span>REST + JWT for state mutations (orders, GPS, promos, reviews)</span>
                </li>
                <li className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Socket.IO Rooms (`customer:id`, `driver:id`, `order:id`, `admin`)</span>
                </li>
                <li className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Typed EventBus → Drop-in Redis Pub/Sub / Kafka for Phase 2</span>
                </li>
                <li className="flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>SQLite (`node:sqlite`) → PostgreSQL + PostGIS Geo-indexing</span>
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* Order Inspector Modal */}
      {inspectedOrder && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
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

            {/* Nearest Driver Candidates Leaderboard */}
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

            {/* Order Chat Transcript */}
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
  );
}
