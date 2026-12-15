import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  DollarSign,
  Languages,
  LogOut,
  Package,
  Plus,
  Power,
  RefreshCw,
  Sparkles,
  Store as StoreIcon,
  UtensilsCrossed,
} from 'lucide-react';
import {
  ORDER_STATUS_LABELS,
  type LanguageCode,
  type Order,
  type Product,
  type Store,
  type UserProfile,
} from '@carto/shared';
import { apiRequest } from './api';
import { InstallAppButton } from './components/InstallAppButton';

const SOCKET_URL = import.meta.env.VITE_API_URL ?? '';

interface MerchantWorkspaceResponse {
  store: Store;
  products: Product[];
  orders: Order[];
  stats: {
    totalRevenue: number;
    activeOrders: number;
    deliveredOrders: number;
    totalOrders: number;
  };
}

export default function App() {
  const [lang, setLang] = useState<LanguageCode>('ar');
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem('carto_merchant_token')
  );
  const [user, setUser] = useState<UserProfile | null>(null);
  const [workspace, setWorkspace] = useState<MerchantWorkspaceResponse | null>(null);
  const [tab, setTab] = useState<'orders' | 'menu'>('orders');
  const [authForm, setAuthForm] = useState({ email: '', password: '' });
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [newItem, setNewItem] = useState({
    nameAr: '',
    nameEn: '',
    price: 95,
    imageEmoji: '🍽️',
    weightKg: 0.5,
  });

  const socketRef = useRef<Socket | null>(null);
  const langRef = useRef(lang);
  langRef.current = lang;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const loadWorkspace = useCallback(async () => {
    if (!token) return;
    try {
      const [meRes, wsRes] = await Promise.all([
        apiRequest<{ user: UserProfile }>('/api/auth/me', {}, token),
        apiRequest<MerchantWorkspaceResponse>('/api/merchant/workspace', {}, token),
      ]);
      setUser(meRes.user);
      setWorkspace(wsRes);
    } catch {
      localStorage.removeItem('carto_merchant_token');
      setToken(null);
      setUser(null);
      setWorkspace(null);
    }
  }, [token]);

  const loadWorkspaceRef = useRef(loadWorkspace);
  loadWorkspaceRef.current = loadWorkspace;

  useEffect(() => {
    if (token) loadWorkspace();
  }, [token, loadWorkspace]);

  useEffect(() => {
    const storeId = user?.storeId;
    if (!token || !storeId) return;

    const socket = io(SOCKET_URL || window.location.origin, {
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join:merchant', storeId);
      loadWorkspaceRef.current();
    });

    socket.on('order:created', (order: Order) => {
      loadWorkspaceRef.current();
      showToastRef.current(
        langRef.current === 'ar'
          ? `🔔 طلب جديد للمتجر (${order.id})!`
          : `🔔 New store order (${order.id})!`
      );
    });

    socket.on('order:updated', () => {
      loadWorkspaceRef.current();
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user?.storeId, token]);

  useEffect(() => {
    if (!token) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        loadWorkspaceRef.current();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [token]);

  const login = async (email: string, password: string) => {
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>(
        '/api/auth/login',
        { method: 'POST', body: JSON.stringify({ email, password }) }
      );
      if (!['merchant', 'admin'].includes(res.user.role)) {
        throw new Error(
          lang === 'ar'
            ? 'هذا الحساب ليس لحساب متجر شريك'
            : 'Account is not a merchant partner'
        );
      }
      localStorage.setItem('carto_merchant_token', res.token);
      setToken(res.token);
      setUser(res.user);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleToggleStoreOpen = async () => {
    if (!token) return;
    try {
      const res = await apiRequest<{ store: Store }>(
        '/api/merchant/store/toggle',
        { method: 'PATCH' },
        token
      );
      setWorkspace((prev) => (prev ? { ...prev, store: res.store } : prev));
      showToast(
        res.store.isOpen
          ? lang === 'ar'
            ? '🟢 المتجر مفتوح الآن لاستقبال الطلبات'
            : '🟢 Store is now OPEN'
          : lang === 'ar'
          ? '🔴 تم إغلاق المتجر مؤقتاً'
          : '🔴 Store is now CLOSED'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleMarkPreparing = async (orderId: string) => {
    if (!token) return;
    try {
      await apiRequest(
        `/api/orders/${orderId}/status`,
        { method: 'PATCH', body: JSON.stringify({ status: 'preparing' }) },
        token
      );
      showToast(
        lang === 'ar'
          ? '👨‍🍳 تم بدء تحضير الطلب وإشعار العميل والكابتن!'
          : '👨‍🍳 Marked Preparing!'
      );
      loadWorkspace();
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleToggleProduct = async (product: Product) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ product: Product }>(
        `/api/merchant/products/${product.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isAvailable: !product.isAvailable }),
        },
        token
      );
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              products: prev.products.map((p) =>
                p.id === product.id ? res.product : p
              ),
            }
          : prev
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const res = await apiRequest<{ product: Product }>(
        '/api/merchant/products',
        {
          method: 'POST',
          body: JSON.stringify({
            nameAr: newItem.nameAr.trim(),
            nameEn: newItem.nameEn.trim() || newItem.nameAr.trim(),
            price: Number(newItem.price),
            imageEmoji: newItem.imageEmoji || '🍽️',
            weightKg: Number(newItem.weightKg) || 0.5,
          }),
        },
        token
      );
      setWorkspace((prev) =>
        prev ? { ...prev, products: [res.product, ...prev.products] } : prev
      );
      setNewItem({ nameAr: '', nameEn: '', price: 95, imageEmoji: '🍽️', weightKg: 0.5 });
      showToast(lang === 'ar' ? 'تمت إضافة الصنف للقائمة!' : 'Menu item added!');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const activeOrders = useMemo(
    () =>
      (workspace?.orders ?? []).filter(
        (o) => !['delivered', 'cancelled'].includes(o.status)
      ),
    [workspace?.orders]
  );

  if (!token || !workspace) {
    return (
      <div className="min-h-screen bg-[#111834] text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900/90 border border-violet-500/25 rounded-3xl p-6 sm:p-8 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img
                src={`${import.meta.env.BASE_URL}logo.webp`}
                alt="Carto Partner"
                className="w-12 h-12 rounded-2xl bg-white p-1 object-contain shadow-lg"
              />
              <div>
                <h1 className="text-xl font-extrabold">Carto Partner</h1>
                <p className="text-xs text-violet-300">
                  {lang === 'ar'
                    ? 'بوابة المتاجر والمطاعم الشريكة'
                    : 'Merchant & Kitchen Portal'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="px-3 py-1.5 rounded-xl bg-white/10 text-xs font-bold flex items-center gap-1"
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

          <form
            onSubmit={(e) => {
              e.preventDefault();
              login(authForm.email, authForm.password);
            }}
            className="space-y-3"
          >
            <input
              type="email"
              required
              placeholder={lang === 'ar' ? 'بريد المتجر' : 'Merchant Email'}
              value={authForm.email}
              onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-[#111834] border border-violet-500/30 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            <input
              type="password"
              required
              placeholder={lang === 'ar' ? 'كلمة المرور' : 'Password'}
              value={authForm.password}
              onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-[#111834] border border-violet-500/30 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold text-sm shadow-lg"
            >
              {lang === 'ar' ? 'دخول لوحة المتجر' : 'Sign In as Merchant'}
            </button>
          </form>

          <button
            type="button"
            disabled={authLoading}
            onClick={() => login('merchant@carto.app', 'carto123')}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 shadow"
          >
            <Sparkles className="w-4 h-4" />
            {lang === 'ar'
              ? 'دخول تجريبي فوري (مشويات النيل - Nile Grill)'
              : 'Instant Demo Login (Nile Grill)'}
          </button>

          <div className="pt-2 border-t border-white/10">
            <InstallAppButton lang={lang} variant="auth" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 pb-12">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[1200] bg-[#111834] text-white px-4 py-2.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold flex items-center gap-2 border border-violet-500/40">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <header className="bg-[#111834] text-white px-4 py-4 border-b border-violet-500/20 shadow-xl">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}logo.webp`}
              alt="Carto"
              className="w-11 h-11 rounded-2xl bg-white p-1 object-contain shadow"
            />
            <div>
              <h1 className="font-extrabold text-base flex items-center gap-2">
                <span>{workspace.store.imageEmoji}</span>
                <span>
                  {lang === 'ar' ? workspace.store.nameAr : workspace.store.nameEn}
                </span>
              </h1>
              <p className="text-[11px] text-violet-300">
                Carto Partner Portal • ⭐ {workspace.store.rating}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <InstallAppButton lang={lang} variant="header" />
            <button
              onClick={handleToggleStoreOpen}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${
                workspace.store.isOpen
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-rose-500 text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {workspace.store.isOpen
                ? lang === 'ar'
                  ? 'مفتوح للطلبات'
                  : 'Open'
                : lang === 'ar'
                ? 'مغلق مؤقتاً'
                : 'Closed'}
            </button>
            <button
              onClick={loadWorkspace}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 text-xs font-bold"
            >
              {lang === 'ar' ? 'EN' : 'AR'}
            </button>
            <button
              onClick={() => {
                localStorage.removeItem('carto_merchant_token');
                setToken(null);
                setWorkspace(null);
              }}
              className="p-2 rounded-xl bg-rose-950 text-rose-300"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-5 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            {
              label: lang === 'ar' ? 'إجمالي المبيعات' : 'Store Revenue',
              value: `${workspace.stats.totalRevenue} EGP`,
              icon: <DollarSign className="w-5 h-5 text-violet-600" />,
            },
            {
              label: lang === 'ar' ? 'طلبات قيد التنفيذ' : 'Active Orders',
              value: workspace.stats.activeOrders,
              icon: <ChefHat className="w-5 h-5 text-amber-500" />,
            },
            {
              label: lang === 'ar' ? 'طلبات مكتملة' : 'Delivered',
              value: workspace.stats.deliveredOrders,
              icon: <Package className="w-5 h-5 text-emerald-600" />,
            },
            {
              label: lang === 'ar' ? 'أصناف القائمة' : 'Menu Items',
              value: workspace.products.length,
              icon: <UtensilsCrossed className="w-5 h-5 text-indigo-600" />,
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex items-center justify-between"
            >
              <div>
                <div className="text-[11px] font-bold text-slate-500">{kpi.label}</div>
                <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                  {kpi.value}
                </div>
              </div>
              <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                {kpi.icon}
              </div>
            </div>
          ))}
        </div>

        <div className="flex gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 w-fit">
          <button
            onClick={() => setTab('orders')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 ${
              tab === 'orders'
                ? 'bg-[#111834] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ChefHat className="w-4 h-4" />
            {lang === 'ar'
              ? `طلبات المطبخ (${activeOrders.length})`
              : `Live Orders (${activeOrders.length})`}
          </button>
          <button
            onClick={() => setTab('menu')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 ${
              tab === 'menu'
                ? 'bg-[#111834] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <StoreIcon className="w-4 h-4" />
            {lang === 'ar' ? 'إدارة الأصناف والأسعار' : 'Menu & Availability'}
          </button>
        </div>

        {tab === 'orders' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {workspace.orders.length === 0 ? (
              <div className="md:col-span-2 bg-white rounded-3xl border border-slate-200 p-10 text-center text-slate-500 font-bold">
                {lang === 'ar'
                  ? 'لا توجد طلبات مسجلة لهذا المتجر حتى الآن'
                  : 'No store orders yet'}
              </div>
            ) : (
              workspace.orders.map((order) => {
                const canStartPrep = ['assigned', 'accepted'].includes(order.status);
                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-400">
                          {order.id} • {order.customerName}
                        </div>
                        <div className="font-extrabold text-sm text-slate-900">
                          {order.subtotal} {lang === 'ar' ? 'ج.م' : 'EGP'} •{' '}
                          {order.items.length} {lang === 'ar' ? 'صنف' : 'items'}
                        </div>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-violet-50 text-violet-700 text-xs font-extrabold">
                        {lang === 'ar'
                          ? ORDER_STATUS_LABELS[order.status].ar
                          : ORDER_STATUS_LABELS[order.status].en}
                      </span>
                    </div>

                    {order.scheduledFor && (
                      <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        {lang === 'ar' ? 'طلب مجدول لـ:' : 'Scheduled for:'}{' '}
                        {new Date(order.scheduledFor).toLocaleString()}
                      </div>
                    )}

                    <div className="bg-slate-50 rounded-2xl p-3 space-y-1 text-xs">
                      {order.items.map((item) => (
                        <div
                          key={item.productId}
                          className="flex justify-between font-bold text-slate-800"
                        >
                          <span>
                            {item.imageEmoji} {lang === 'ar' ? item.nameAr : item.nameEn} ×{' '}
                            {item.quantity}
                          </span>
                          <span>{item.price * item.quantity} EGP</span>
                        </div>
                      ))}
                      {order.notes && (
                        <div className="pt-1.5 mt-1.5 border-t border-slate-200 text-slate-600">
                          📝 {order.notes}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>
                        🛵{' '}
                        {order.driverName
                          ? `${order.driverName}`
                          : lang === 'ar'
                          ? 'جاري ترشيح دليفري'
                          : 'Matching rider'}
                      </span>
                      {canStartPrep && (
                        <button
                          onClick={() => handleMarkPreparing(order.id)}
                          className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold flex items-center gap-1.5 shadow"
                        >
                          <ChefHat className="w-4 h-4" />
                          {lang === 'ar' ? 'بدء التحضير' : 'Start Preparing'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'menu' && (
          <div className="space-y-4">
            <form
              onSubmit={handleAddItem}
              className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs"
            >
              <input
                required
                placeholder={lang === 'ar' ? 'اسم الصنف بالعربي' : 'Arabic Name'}
                value={newItem.nameAr}
                onChange={(e) => setNewItem({ ...newItem, nameAr: e.target.value })}
                className="px-3 py-2.5 rounded-xl border border-slate-200 col-span-2"
              />
              <input
                placeholder={lang === 'ar' ? 'الاسم بالإنجليزي' : 'English Name'}
                value={newItem.nameEn}
                onChange={(e) => setNewItem({ ...newItem, nameEn: e.target.value })}
                className="px-3 py-2.5 rounded-xl border border-slate-200"
              />
              <input
                type="number"
                required
                placeholder={lang === 'ar' ? 'السعر' : 'Price'}
                value={newItem.price}
                onChange={(e) =>
                  setNewItem({ ...newItem, price: Number(e.target.value) })
                }
                className="px-3 py-2.5 rounded-xl border border-slate-200 font-bold"
              />
              <input
                placeholder="Emoji"
                value={newItem.imageEmoji}
                onChange={(e) => setNewItem({ ...newItem, imageEmoji: e.target.value })}
                className="px-3 py-2.5 rounded-xl border border-slate-200"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold flex items-center justify-center gap-1"
              >
                <Plus className="w-4 h-4" />
                {lang === 'ar' ? 'إضافة صنف' : 'Add'}
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {workspace.products.map((prod) => (
                <div
                  key={prod.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-2xl">{prod.imageEmoji}</span>
                    <div className="min-w-0">
                      <div className="font-extrabold text-xs text-slate-900 truncate">
                        {lang === 'ar' ? prod.nameAr : prod.nameEn}
                      </div>
                      <div className="text-xs font-bold text-violet-700">
                        {prod.price} {lang === 'ar' ? 'ج.م' : 'EGP'}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => handleToggleProduct(prod)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold shrink-0 ${
                      prod.isAvailable
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {prod.isAvailable
                      ? lang === 'ar'
                        ? 'متاح'
                        : 'Available'
                      : lang === 'ar'
                      ? 'نفد'
                      : 'Sold Out'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
