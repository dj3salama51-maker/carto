import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Bell,
  CheckCircle2,
  Clock,
  Compass,
  DollarSign,
  Gift,
  History,
  Languages,
  LogOut,
  MapPin,
  MessageSquare,
  Navigation,
  PauseCircle,
  Phone,
  PlayCircle,
  Power,
  Radar,
  Route,
  Send,
  Star,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  haversineDistanceKm,
  ORDER_STATUS_LABELS,
  VEHICLE_LABELS,
  type AppNotification,
  type DriverAccountSummary,
  type DriverLedgerTransaction,
  type DriverPayout,
  type DriverProfile,
  type DriverSettlement,
  type LanguageCode,
  type Order,
  type OrderMessage,
  type OrderStatus,
  type RouteDistanceResult,
  type UserProfile,
  type VehicleType,
} from '@carto/shared';
import { apiRequest } from './api';
import { CartoMap, type MapMarker, type MapPolylineSegment } from './components/CartoMap';
import { EarningsDashboard } from './components/EarningsDashboard';
import { InstallAppButton } from './components/InstallAppButton';

const SOCKET_URL = import.meta.env.VITE_API_URL ?? '';

export default function App() {
  const [lang, setLang] = useState<LanguageCode>('ar');
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem('carto_driver_token')
  );
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useState<'active' | 'earnings' | 'history'>('active');

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authForm, setAuthForm] = useState({
    email: '',
    password: '',
    name: '',
    phone: '+2010',
    vehicleType: 'motorcycle' as VehicleType,
    plateNumber: '',
  });
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const [watchingGps, setWatchingGps] = useState(false);
  const [manualOverride, setManualOverride] = useState(false);
  const [autoDriving, setAutoDriving] = useState(false);
  const [countdownSec, setCountdownSec] = useState<number>(30);

  // In-Trip Chat, Payouts & Notifications
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<OrderMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [payouts, setPayouts] = useState<DriverPayout[]>([]);
  const [availablePayoutBalance, setAvailablePayoutBalance] = useState<number>(0);
  const [ledgerSummary, setLedgerSummary] = useState<DriverAccountSummary | null>(null);
  const [ledgerTransactions, setLedgerTransactions] = useState<DriverLedgerTransaction[]>([]);
  const [settlements, setSettlements] = useState<DriverSettlement[]>([]);
  const [payoutForm, setPayoutForm] = useState<{
    amount: number;
    method: DriverPayout['method'];
    note: string;
  }>({ amount: 100, method: 'instapay', note: '' });
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [activeLegRoute, setActiveLegRoute] = useState<RouteDistanceResult | null>(null);
  const [storeToCustRoute, setStoreToCustRoute] = useState<RouteDistanceResult | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const driverRef = useRef<DriverProfile | null>(null);
  const activeLegRouteRef = useRef<RouteDistanceResult | null>(null);
  const lastRouteKeyRef = useRef<string>('');
  const lastLiveSentRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);

  activeLegRouteRef.current = activeLegRoute;

  useEffect(() => {
    driverRef.current = driver;
  }, [driver]);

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

  const loadDriverWorkspace = useCallback(async () => {
    if (!token) return;
    try {
      const [profileRes, ordersRes, payoutRes, ledgerRes, notifRes] = await Promise.all([
        apiRequest<{ driver: DriverProfile }>('/api/drivers/me/profile', {}, token),
        apiRequest<{ orders: Order[] }>('/api/orders', {}, token),
        apiRequest<{
          payouts: DriverPayout[];
          balance: { availableForPayout: number };
        }>('/api/drivers/me/payouts', {}, token).catch(() => ({
          payouts: [],
          balance: { availableForPayout: 0 },
        })),
        apiRequest<{
          summary: DriverAccountSummary | null;
          transactions: DriverLedgerTransaction[];
          settlements: DriverSettlement[];
        }>('/api/drivers/me/ledger', {}, token).catch(() => ({
          summary: null,
          transactions: [],
          settlements: [],
        })),
        apiRequest<{ notifications: AppNotification[]; unreadCount: number }>(
          '/api/notifications',
          {},
          token
        ).catch(() => ({ notifications: [], unreadCount: 0 })),
      ]);
      setDriver(profileRes.driver);
      setOrders(ordersRes.orders);
      setPayouts(payoutRes.payouts);
      setAvailablePayoutBalance(payoutRes.balance.availableForPayout);
      setLedgerSummary(ledgerRes.summary);
      setLedgerTransactions(ledgerRes.transactions ?? []);
      setSettlements(ledgerRes.settlements);
      setNotifications(notifRes.notifications);
      setUnreadNotifs(notifRes.unreadCount);
    } catch {
      localStorage.removeItem('carto_driver_token');
      setToken(null);
      setDriver(null);
    }
  }, [token]);

  const loadDriverWorkspaceRef = useRef(loadDriverWorkspace);
  loadDriverWorkspaceRef.current = loadDriverWorkspace;

  useEffect(() => {
    if (token) loadDriverWorkspace();
  }, [token, loadDriverWorkspace]);

  useEffect(() => {
    if (!token) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        loadDriverWorkspaceRef.current();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [token]);

  useEffect(() => {
    const driverId = driver?.userId;
    if (!driverId || !token) return;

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
      socket.emit('join:driver', driverId);
      loadDriverWorkspaceRef.current();
    });

    const upsertOrder = (incoming: Order) => {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === incoming.id);
        if (exists) return prev.map((o) => (o.id === incoming.id ? incoming : o));
        return [incoming, ...prev];
      });
    };

    socket.on('order:assigned', (order: Order) => {
      upsertOrder(order);
      setCountdownSec(30);
      showToastRef.current(
        langRef.current === 'ar'
          ? `🔔 طلب جديد قريب منك (${order.id})!`
          : `🔔 New nearest-driver order (${order.id})!`
      );
    });

    socket.on('order:updated', upsertOrder);
    socket.on('order:unassigned', ({ orderId }: { orderId: string }) => {
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
    });
    socket.on('driver:status', (updated: DriverProfile) => {
      setDriver(updated);
    });
    socket.on('payout:updated', (payout: DriverPayout) => {
      setPayouts((prev) => [payout, ...prev.filter((p) => p.id !== payout.id)]);
      loadDriverWorkspaceRef.current();
    });
    socket.on('accounting:updated', () => {
      loadDriverWorkspaceRef.current();
    });
    socket.on('notification:new', (notif: AppNotification) => {
      setNotifications((prev) =>
        prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev].slice(0, 30)
      );
      setUnreadNotifs((c) => c + 1);
    });
    socket.on('order:message', (msg: OrderMessage) => {
      setChatMessages((prev) =>
        prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
      );
      if (msg.senderId !== driverId) {
        showToastRef.current(
          langRef.current === 'ar'
            ? `💬 رسالة من العميل: ${msg.text.slice(0, 32)}`
            : `💬 Customer: ${msg.text.slice(0, 32)}`
        );
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [driver?.userId, token]);

  const incomingOrder = useMemo(
    () => orders.find((o) => o.status === 'assigned') ?? null,
    [orders]
  );

  const activeOrder = useMemo(
    () =>
      orders.find((o) =>
        ['accepted', 'preparing', 'picked_up', 'on_the_way'].includes(o.status)
      ) ?? null,
    [orders]
  );

  const historyOrders = useMemo(
    () => orders.filter((o) => ['delivered', 'cancelled'].includes(o.status)),
    [orders]
  );

  // Load messages when activeOrder changes or chat opens
  useEffect(() => {
    if (!activeOrder || !token) {
      setChatMessages([]);
      return;
    }
    apiRequest<{ messages: OrderMessage[] }>(
      `/api/orders/${activeOrder.id}/messages`,
      {},
      token
    )
      .then((res) => setChatMessages(res.messages))
      .catch(() => setChatMessages([]));
  }, [activeOrder?.id, token]);

  // Visual 30s countdown on incoming offer
  useEffect(() => {
    if (!incomingOrder) return;
    setCountdownSec(30);
    const id = setInterval(() => {
      setCountdownSec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [incomingOrder?.id]);

  const updateGpsOnServer = useCallback(
    async (
      lat: number,
      lng: number,
      speedKmh = 28,
      source: 'live' | 'manual' = 'manual'
    ) => {
      if (!token) return;
      try {
        const res = await apiRequest<{ driver: DriverProfile }>(
          '/api/drivers/me/location',
          {
            method: 'PUT',
            body: JSON.stringify({ lat, lng, speedKmh, source }),
          },
          token
        );
        setDriver(res.driver);
      } catch (err) {
        showToast((err as Error).message);
      }
    },
    [token, showToast]
  );

  // Automatic real-time direct GPS watch while driver is online (unless manually overridden)
  useEffect(() => {
    if (!token || !driver?.userId || !driver.isOnline || manualOverride) {
      if (watchIdRef.current != null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setWatchingGps(false);
      return;
    }

    if (!navigator.geolocation) {
      setWatchingGps(false);
      return;
    }

    setWatchingGps(true);
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const now = Date.now();
        const prev = lastLiveSentRef.current;

        const movedKm = prev
          ? haversineDistanceKm({ lat: prev.lat, lng: prev.lng }, { lat, lng })
          : 999;
        const elapsedMs = prev ? now - prev.ts : 999999;

        if (movedKm >= 0.01 || elapsedMs >= 5000) {
          lastLiveSentRef.current = { lat, lng, ts: now };
          updateGpsOnServer(
            lat,
            lng,
            Math.max(0, Math.round((pos.coords.speed ?? 0) * 3.6)),
            'live'
          );
        }
      },
      () => {
        setWatchingGps(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );

    watchIdRef.current = id;
    return () => {
      navigator.geolocation.clearWatch(id);
      if (watchIdRef.current === id) {
        watchIdRef.current = null;
      }
    };
  }, [token, driver?.userId, driver?.isOnline, manualOverride, updateGpsOnServer]);

  // Fetch actual road route (Google Routes / OSRM fastest) for active trip leg & next leg
  const focusOrderForEffect = activeOrder ?? incomingOrder;
  useEffect(() => {
    if (!token || !driver || !focusOrderForEffect) {
      setActiveLegRoute(null);
      setStoreToCustRoute(null);
      lastRouteKeyRef.current = '';
      return;
    }

    const goingToStore = ['assigned', 'accepted', 'preparing'].includes(
      focusOrderForEffect.status
    );
    const toLat = goingToStore
      ? focusOrderForEffect.storeLat ?? focusOrderForEffect.deliveryLat
      : focusOrderForEffect.deliveryLat;
    const toLng = goingToStore
      ? focusOrderForEffect.storeLng ?? focusOrderForEffect.deliveryLng
      : focusOrderForEffect.deliveryLng;

    const reqKey = `${focusOrderForEffect.id}:${goingToStore ? 'store' : 'cust'}:${driver.lat.toFixed(3)},${driver.lng.toFixed(3)}->${toLat.toFixed(4)},${toLng.toFixed(4)}`;
    if (lastRouteKeyRef.current === reqKey) return;
    lastRouteKeyRef.current = reqKey;

    let cancelled = false;
    apiRequest<{ route: RouteDistanceResult }>(
      `/api/geo/route?fromLat=${driver.lat}&fromLng=${driver.lng}&toLat=${toLat}&toLng=${toLng}`,
      {},
      token
    )
      .then((res) => {
        if (!cancelled) setActiveLegRoute(res.route);
      })
      .catch(() => {
        // fallback handled cleanly
      });

    if (
      goingToStore &&
      focusOrderForEffect.storeLat != null &&
      focusOrderForEffect.storeLng != null
    ) {
      if (focusOrderForEffect.routeGeometry && focusOrderForEffect.routeGeometry.length >= 2) {
        setStoreToCustRoute({
          distanceKm: focusOrderForEffect.routeDistanceKm ?? 0,
          durationMinutes: focusOrderForEffect.routeDurationMinutes ?? 10,
          straightLineKm: 0,
          source: focusOrderForEffect.routeSource ?? 'osrm',
          geometry: focusOrderForEffect.routeGeometry,
        });
      } else {
        apiRequest<{ route: RouteDistanceResult }>(
          `/api/geo/route?fromLat=${focusOrderForEffect.storeLat}&fromLng=${focusOrderForEffect.storeLng}&toLat=${focusOrderForEffect.deliveryLat}&toLng=${focusOrderForEffect.deliveryLng}`,
          {},
          token
        )
          .then((res) => {
            if (!cancelled) setStoreToCustRoute(res.route);
          })
          .catch(() => {});
      }
    } else {
      setStoreToCustRoute(null);
    }

    return () => {
      cancelled = true;
    };
  }, [
    token,
    driver?.lat,
    driver?.lng,
    focusOrderForEffect?.id,
    focusOrderForEffect?.status,
    focusOrderForEffect?.storeLat,
    focusOrderForEffect?.storeLng,
    focusOrderForEffect?.deliveryLat,
    focusOrderForEffect?.deliveryLng,
    focusOrderForEffect?.routeGeometry,
    focusOrderForEffect?.routeDistanceKm,
    focusOrderForEffect?.routeDurationMinutes,
    focusOrderForEffect?.routeSource,
  ]);

  // Smooth Auto-Drive Simulator loop following actual road polyline waypoints
  useEffect(() => {
    if (!autoDriving || !activeOrder) {
      return;
    }

    const interval = setInterval(() => {
      const currentDriver = driverRef.current;
      if (!currentDriver) return;

      const goingToStore =
        activeOrder.status === 'accepted' || activeOrder.status === 'preparing';
      const targetLat = goingToStore
        ? activeOrder.storeLat ?? currentDriver.lat
        : activeOrder.deliveryLat;
      const targetLng = goingToStore
        ? activeOrder.storeLng ?? currentDriver.lng
        : activeOrder.deliveryLng;

      const dist = haversineDistanceKm(
        { lat: currentDriver.lat, lng: currentDriver.lng },
        { lat: targetLat, lng: targetLng }
      );

      if (dist <= 0.08) {
        setAutoDriving(false);
        showToast(
          lang === 'ar'
            ? '📍 وصلت إلى الوجهة المستهدفة!'
            : '📍 Arrived at target destination!'
        );
        return;
      }

      // Advance along actual road geometry waypoints when available
      const geom = activeLegRouteRef.current?.geometry;
      let nextLat: number;
      let nextLng: number;
      if (geom && geom.length > 2) {
        let closestIdx = 0;
        let minD = Number.POSITIVE_INFINITY;
        for (let i = 0; i < geom.length; i++) {
          const d = haversineDistanceKm(
            { lat: currentDriver.lat, lng: currentDriver.lng },
            { lat: geom[i][0], lng: geom[i][1] }
          );
          if (d < minD) {
            minD = d;
            closestIdx = i;
          }
        }
        let targetIdx = Math.min(geom.length - 1, closestIdx + 2);
        while (
          targetIdx < geom.length - 1 &&
          haversineDistanceKm(
            { lat: currentDriver.lat, lng: currentDriver.lng },
            { lat: geom[targetIdx][0], lng: geom[targetIdx][1] }
          ) < 0.05
        ) {
          targetIdx++;
        }
        nextLat = Number(geom[targetIdx][0].toFixed(6));
        nextLng = Number(geom[targetIdx][1].toFixed(6));
      } else {
        nextLat = Number(
          (currentDriver.lat + (targetLat - currentDriver.lat) * 0.28).toFixed(6)
        );
        nextLng = Number(
          (currentDriver.lng + (targetLng - currentDriver.lng) * 0.28).toFixed(6)
        );
      }

      updateGpsOnServer(nextLat, nextLng, 36, 'live');
    }, 1500);

    return () => clearInterval(interval);
  }, [autoDriving, activeOrder, lang, showToast, updateGpsOnServer]);

  const loginWithCredentials = async (email: string, password: string) => {
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>(
        '/api/auth/login',
        { method: 'POST', body: JSON.stringify({ email, password }) }
      );
      if (res.user.role !== 'driver') {
        throw new Error(
          lang === 'ar' ? 'هذا الحساب ليس لحساب دليفري' : 'Not a driver account'
        );
      }
      localStorage.setItem('carto_driver_token', res.token);
      setToken(res.token);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthLoading(false);
    }
  };

  const registerDriver = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            name: authForm.name.trim(),
            email: authForm.email.trim(),
            password: authForm.password,
            phone: authForm.phone.trim(),
            role: 'driver',
            vehicleType: authForm.vehicleType,
            plateNumber: authForm.plateNumber.trim(),
            lang,
          }),
        }
      );
      localStorage.setItem('carto_driver_token', res.token);
      setToken(res.token);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    setAutoDriving(false);
    if (watchIdRef.current != null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    localStorage.removeItem('carto_driver_token');
    setToken(null);
    setDriver(null);
    setOrders([]);
  };

  const toggleDutyOnline = async () => {
    if (!token || !driver) return;
    try {
      const res = await apiRequest<{ driver: DriverProfile }>(
        '/api/drivers/me/status',
        {
          method: 'PUT',
          body: JSON.stringify({ isOnline: !driver.isOnline }),
        },
        token
      );
      setDriver(res.driver);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const changeVehicle = async (vehicleType: VehicleType) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ driver: DriverProfile }>(
        '/api/drivers/me/status',
        {
          method: 'PUT',
          body: JSON.stringify({ vehicleType }),
        },
        token
      );
      setDriver(res.driver);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const toggleRealGpsWatch = () => {
    if (!navigator.geolocation) {
      showToast(lang === 'ar' ? 'المتصفح لا يدعم GPS' : 'Geolocation unsupported');
      return;
    }
    if (watchingGps && !manualOverride) {
      setManualOverride(true);
      showToast(lang === 'ar' ? 'تم إيقاف البث التلقائي مؤقتاً' : 'Live GPS paused');
      return;
    }
    setAutoDriving(false);
    setManualOverride(false);
    lastLiveSentRef.current = null;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        lastLiveSentRef.current = { lat, lng, ts: Date.now() };
        updateGpsOnServer(lat, lng, 0, 'live');
        showToast(
          lang === 'ar'
            ? '🟢 تم تفعيل بث الـ GPS المباشر تلقائياً'
            : '🟢 Live direct GPS streaming active'
        );
      },
      () => {
        showToast(lang === 'ar' ? 'تعذر قراءة GPS الحقيقي' : 'GPS read failed');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleRespond = async (orderId: string, accept: boolean) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/orders/${orderId}/respond`,
        {
          method: 'POST',
          body: JSON.stringify({ accept }),
        },
        token
      );
      if (accept) {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
        showToast(lang === 'ar' ? 'تم قبول الطلب! تم تفعيل المسار الحي' : 'Order accepted! Live route active');
        if (driverRef.current) {
          updateGpsOnServer(driverRef.current.lat, driverRef.current.lng, 20, 'live');
        }
        if (!manualOverride && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const lat = Number(pos.coords.latitude.toFixed(6));
              const lng = Number(pos.coords.longitude.toFixed(6));
              lastLiveSentRef.current = { lat, lng, ts: Date.now() };
              updateGpsOnServer(lat, lng, 15, 'live');
            },
            () => {},
            { enableHighAccuracy: true, timeout: 6000 }
          );
        }
      } else {
        setOrders((prev) => prev.filter((o) => o.id !== orderId));
        showToast(
          lang === 'ar'
            ? 'تم رفض الطلب وتحويله تلقائياً لأقرب دليفري آخر'
            : 'Declined & auto-cascaded to next nearest driver'
        );
      }
      loadDriverWorkspace();
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAdvanceStatus = async (orderId: string, nextStatus: OrderStatus) => {
    if (!token) return;
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/orders/${orderId}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        },
        token
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      if (nextStatus === 'delivered') {
        setAutoDriving(false);
        loadDriverWorkspace();
        showToast(
          lang === 'ar'
            ? '🎉 تم التسليم وإضافة الأرباح لحسابك!'
            : '🎉 Delivered! Earnings added.'
        );
      }
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSendChat = async (quickText?: string) => {
    const content = (quickText ?? chatText).trim();
    if (!content || !activeOrder || !token) return;
    try {
      const res = await apiRequest<{ message: OrderMessage }>(
        `/api/orders/${activeOrder.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ text: content }),
        },
        token
      );
      setChatMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      if (!quickText) setChatText('');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const res = await apiRequest<{
        payout: DriverPayout;
        balance: { availableForPayout: number };
      }>(
        '/api/drivers/me/payout',
        { method: 'POST', body: JSON.stringify(payoutForm) },
        token
      );
      setPayouts((prev) => [res.payout, ...prev]);
      setAvailablePayoutBalance(res.balance.availableForPayout);
      setPayoutForm({ amount: 100, method: 'instapay', note: '' });
      showToast(
        lang === 'ar'
          ? '💸 تم إرسال طلب سحب الأرباح بنجاح!'
          : '💸 Payout request submitted!'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleMarkNotificationsRead = () => {
    if (!token) return;
    setUnreadNotifs(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    apiRequest('/api/notifications/read-all', { method: 'POST' }, token).catch(() => {});
  };

  if (!token || !driver) {
    return (
      <div className="min-h-screen bg-[#111834] text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900/95 border border-violet-500/25 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img
                src={`${import.meta.env.BASE_URL}logo.webp`}
                alt="Carto Captain"
                className="w-12 h-12 rounded-2xl bg-white p-1 object-contain shadow-lg"
              />
              <div>
                <h1 className="text-xl font-extrabold">Carto Captain</h1>
                <p className="text-xs text-violet-300">
                  {lang === 'ar'
                    ? 'منصة الدليفري الاحترافية بالـ GPS الحي'
                    : 'Pro Live GPS Rider Cockpit'}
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

          <div className="grid grid-cols-2 gap-2 bg-slate-800/80 p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
              }}
              className={`py-2 rounded-xl text-xs font-extrabold transition ${
                authMode === 'login'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {lang === 'ar' ? 'تسجيل الدخول' : 'Rider Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError('');
              }}
              className={`py-2 rounded-xl text-xs font-extrabold transition ${
                authMode === 'register'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {lang === 'ar' ? 'انضم ككابتن جديد' : 'Register Rider'}
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (authMode === 'login') {
                loginWithCredentials(authForm.email, authForm.password);
              } else {
                registerDriver();
              }
            }}
            className="space-y-3"
          >
            {authMode === 'register' && (
              <>
                <input
                  type="text"
                  required
                  placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                  value={authForm.name}
                  onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="tel"
                    required
                    placeholder={lang === 'ar' ? 'رقم الهاتف' : 'Phone Number'}
                    value={authForm.phone}
                    onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                    className="px-3 py-3 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <select
                    value={authForm.vehicleType}
                    onChange={(e) =>
                      setAuthForm({
                        ...authForm,
                        vehicleType: e.target.value as VehicleType,
                      })
                    }
                    className="px-3 py-3 rounded-xl bg-slate-800 border border-slate-700 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="motorcycle">
                      {lang === 'ar' ? '🛵 موتوسيكل' : '🛵 Motorcycle'}
                    </option>
                    <option value="car">
                      {lang === 'ar' ? '🚗 سيارة' : '🚗 Car'}
                    </option>
                    <option value="bicycle">
                      {lang === 'ar' ? '🚲 دراجة' : '🚲 Bicycle'}
                    </option>
                  </select>
                </div>
                <input
                  type="text"
                  required
                  placeholder={
                    lang === 'ar' ? 'رقم اللوحة (مثال: س ب ع 482)' : 'Plate Number (e.g. ABC-482)'
                  }
                  value={authForm.plateNumber}
                  onChange={(e) =>
                    setAuthForm({ ...authForm, plateNumber: e.target.value })
                  }
                  className="w-full px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </>
            )}
            <input
              type="email"
              required
              placeholder={lang === 'ar' ? 'البريد الإلكتروني' : 'Driver Email'}
              value={authForm.email}
              onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder={lang === 'ar' ? 'كلمة المرور' : 'Password'}
              value={authForm.password}
              onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
              className="w-full px-4 py-3 rounded-xl bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-extrabold text-sm disabled:opacity-60 transition"
            >
              {authMode === 'login'
                ? lang === 'ar'
                  ? 'دخول الكابتن'
                  : 'Rider Sign In'
                : lang === 'ar'
                ? 'تسجيل حساب كابتن'
                : 'Create Rider Account'}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-800">
            <InstallAppButton lang={lang} variant="auth" />
          </div>
        </div>
      </div>
    );
  }

  const currentFocusOrder = activeOrder ?? incomingOrder;
  const mapMarkers: MapMarker[] = [
    {
      id: 'me',
      lat: driver.lat,
      lng: driver.lng,
      label: `${driver.name} (GPS)`,
      emoji: VEHICLE_LABELS[driver.vehicleType].emoji,
      color: '#10B981',
      pulse: driver.isOnline,
    },
  ];
  const routePolylines: MapPolylineSegment[] = [];
  let distToTargetKm: number | null = null;
  let etaToTargetMin: number | null = null;
  let routeSourceText = '';
  let targetCoords: { lat: number; lng: number } | null = null;
  let targetLabel = '';
  if (currentFocusOrder) {
    if (currentFocusOrder.storeLat != null && currentFocusOrder.storeLng != null) {
      mapMarkers.push({
        id: 'store',
        lat: currentFocusOrder.storeLat,
        lng: currentFocusOrder.storeLng,
        label:
          lang === 'ar'
            ? currentFocusOrder.storeNameAr ?? 'المتجر'
            : currentFocusOrder.storeNameEn ?? 'Store',
        emoji: '🏪',
        color: '#2563EB',
      });
    }
    mapMarkers.push({
      id: 'customer',
      lat: currentFocusOrder.deliveryLat,
      lng: currentFocusOrder.deliveryLng,
      label: currentFocusOrder.customerName ?? 'Customer',
      emoji: '📍',
      color: '#F59E0B',
    });

    const goingToStore = ['assigned', 'accepted', 'preparing'].includes(
      currentFocusOrder.status
    );
    const tLat = goingToStore
      ? currentFocusOrder.storeLat ?? currentFocusOrder.deliveryLat
      : currentFocusOrder.deliveryLat;
    const tLng = goingToStore
      ? currentFocusOrder.storeLng ?? currentFocusOrder.deliveryLng
      : currentFocusOrder.deliveryLng;
    targetCoords = { lat: tLat, lng: tLng };

    if (activeLegRoute?.geometry && activeLegRoute.geometry.length >= 2) {
      routePolylines.push({
        coords: activeLegRoute.geometry,
        color: '#10B981',
        weight: 5,
      });
    } else {
      routePolylines.push({
        coords: [
          [driver.lat, driver.lng],
          [tLat, tLng],
        ],
        color: '#10B981',
        weight: 4,
        dashArray: '6 6',
      });
    }

    if (goingToStore && storeToCustRoute?.geometry && storeToCustRoute.geometry.length >= 2) {
      routePolylines.push({
        coords: storeToCustRoute.geometry,
        color: '#6366F1',
        weight: 3.5,
        dashArray: '8 6',
        opacity: 0.78,
      });
    }

    distToTargetKm =
      activeLegRoute?.distanceKm ??
      haversineDistanceKm({ lat: driver.lat, lng: driver.lng }, { lat: tLat, lng: tLng });
    etaToTargetMin = activeLegRoute?.durationMinutes ?? currentFocusOrder.etaMinutes;
    routeSourceText =
      activeLegRoute?.source === 'google_routes'
        ? 'Google Fastest'
        : activeLegRoute?.source === 'osrm'
        ? lang === 'ar'
          ? 'أسرع مسار فعلي'
          : 'Fastest Road'
        : '';
    targetLabel = goingToStore
      ? lang === 'ar'
        ? 'للمتجر'
        : 'to store'
      : lang === 'ar'
      ? 'للعميل'
      : 'to customer';
  }

  return (
    <div className="min-h-screen carto-captain-mesh pb-28">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-bold flex items-center gap-2 border border-slate-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Cockpit Header */}
      <header className="bg-[#111834] text-white px-4 py-4 shadow-xl border-b border-violet-500/25">
        <div className="max-w-4xl mx-auto space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <img
                src={`${import.meta.env.BASE_URL}logo.webp`}
                alt="Carto"
                className="w-11 h-11 rounded-2xl bg-white p-0.5 object-contain shadow-lg"
              />
              <div>
                <h1 className="font-extrabold text-base">{driver.name}</h1>
                <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                  <span>{driver.plateNumber}</span>
                  <span>•</span>
                  <span className="text-amber-400 flex items-center gap-0.5">
                    <Star className="w-3 h-3 fill-amber-400" />
                    {driver.rating}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                      watchingGps
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {watchingGps
                      ? lang === 'ar'
                        ? '🟢 GPS مباشر نشط'
                        : '🟢 Live GPS'
                      : lang === 'ar'
                      ? '🟡 موقع يدوي'
                      : '🟡 Manual Pin'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <button
                  onClick={() => {
                    const next = !notifOpen;
                    setNotifOpen(next);
                    if (next && unreadNotifs > 0) handleMarkNotificationsRead();
                  }}
                  className="relative p-2 rounded-xl bg-white/10 hover:bg-white/20"
                  title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotifs > 0 && (
                    <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-violet-500 text-white text-[10px] font-extrabold flex items-center justify-center">
                      {unreadNotifs > 9 ? '9+' : unreadNotifs}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute end-0 mt-2 w-72 bg-slate-900 border border-violet-500/30 rounded-2xl shadow-2xl z-50 overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-[#111834] flex items-center justify-between text-xs font-extrabold">
                      <span>{lang === 'ar' ? 'الإشعارات' : 'Alerts'}</span>
                      <button onClick={() => setNotifOpen(false)}>
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="max-h-60 overflow-y-auto divide-y divide-slate-800">
                      {notifications.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-400">
                          {lang === 'ar' ? 'لا توجد إشعارات' : 'No alerts'}
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className="p-3 text-xs space-y-0.5">
                            <div className="font-bold text-white">
                              {lang === 'ar' ? n.titleAr : n.titleEn}
                            </div>
                            <div className="text-slate-400">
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
              <button
                onClick={toggleDutyOnline}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition shadow ${
                  driver.isOnline
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                <Power className="w-4 h-4" />
                {driver.isOnline
                  ? lang === 'ar'
                    ? 'متاح الآن'
                    : 'Online'
                  : lang === 'ar'
                  ? 'غير متصل'
                  : 'Offline'}
              </button>
              <button
                onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
                className="p-2 rounded-xl bg-slate-800 text-xs font-bold"
              >
                {lang === 'ar' ? 'EN' : 'AR'}
              </button>
              <button
                onClick={handleLogout}
                className="p-2 rounded-xl bg-rose-950 text-rose-300"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2.5">
              <div className="text-[11px] text-slate-400">
                {lang === 'ar' ? 'الرحلات' : 'Trips'}
              </div>
              <div className="font-extrabold text-sm">{driver.completedTrips}</div>
            </div>
            <button
              onClick={() => setPayoutModalOpen(true)}
              className="bg-slate-900/90 hover:bg-slate-800 border border-violet-500/30 rounded-2xl p-2.5 text-center transition"
            >
              <div className="text-[11px] text-violet-300 flex items-center justify-center gap-1">
                <Wallet className="w-3 h-3" />
                {lang === 'ar' ? 'الأرباح (سحب)' : 'Earnings (Cashout)'}
              </div>
              <div className="font-extrabold text-sm text-emerald-400">
                {driver.totalEarnings} {lang === 'ar' ? 'ج.م' : 'EGP'}
              </div>
            </button>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2.5">
              <div className="text-[11px] text-slate-400">
                {lang === 'ar' ? 'المركبة' : 'Vehicle'}
              </div>
              <select
                value={driver.vehicleType}
                onChange={(e) => changeVehicle(e.target.value as VehicleType)}
                className="bg-transparent font-extrabold text-xs text-center focus:outline-none text-amber-300"
              >
                {(['motorcycle', 'car', 'bicycle'] as const).map((v) => (
                  <option key={v} value={v} className="bg-slate-900">
                    {lang === 'ar' ? VEHICLE_LABELS[v].ar : VEHICLE_LABELS[v].en}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-4">
        <div className="hidden sm:grid grid-cols-3 gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm">
          <button
            onClick={() => setTab('active')}
            className={`py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
              tab === 'active'
                ? 'bg-[#0D132B] text-white shadow-sm'
                : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            <Radar className="w-4 h-4" />
            {lang === 'ar' ? 'الرادار والرحلة الحالية' : 'Radar & Active Trip'}
          </button>
          <button
            onClick={() => setTab('earnings')}
            className={`py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
              tab === 'earnings'
                ? 'bg-[#0D132B] text-white shadow-sm'
                : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            <Wallet className="w-4 h-4" />
            {lang === 'ar' ? 'الأرباح والحساب' : 'Earnings & Ledger'}
          </button>
          <button
            onClick={() => setTab('history')}
            className={`py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
              tab === 'history'
                ? 'bg-[#0D132B] text-white shadow-sm'
                : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            <History className="w-4 h-4" />
            {lang === 'ar'
              ? `السجل (${historyOrders.length})`
              : `History (${historyOrders.length})`}
          </button>
        </div>

        {tab === 'active' && (
          <>
            {/* Incoming Nearest-Driver Offer with Pulsing Radar */}
            {incomingOrder && (
              <div className="bg-gradient-to-br from-amber-50 via-white to-orange-50 border-2 border-amber-400 rounded-[28px] p-5 shadow-2xl space-y-3 animate-carto-offer">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-amber-500 text-slate-950 text-xs font-extrabold animate-pulse">
                      {lang === 'ar'
                        ? `🔔 طلب قريب (${countdownSec}ث)`
                        : `🔔 Nearby Offer (${countdownSec}s)`}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                        incomingOrder.paymentMethod === 'cash'
                          ? 'bg-amber-200 text-amber-950'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {incomingOrder.paymentMethod === 'cash'
                        ? lang === 'ar'
                          ? `💵 تحصيل كاش (${incomingOrder.total} ج.م)`
                          : `💵 Cash COD (${incomingOrder.total})`
                        : lang === 'ar'
                        ? '✅ مدفوع مسبقاً'
                        : '✅ Prepaid'}
                    </span>
                  </div>
                  <span className="font-extrabold text-lg text-emerald-700 flex items-center gap-1">
                    <DollarSign className="w-4 h-4" />+{incomingOrder.deliveryFee}{' '}
                    {lang === 'ar' ? 'ج.م' : 'EGP'}
                    {(incomingOrder.tipAmount ?? 0) > 0 && (
                      <span className="ms-1 px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-[11px] flex items-center gap-0.5">
                        <Gift className="w-3 h-3" />+{incomingOrder.tipAmount}
                      </span>
                    )}
                  </span>
                </div>

                {incomingOrder.scheduledFor && (
                  <div className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {lang === 'ar' ? 'مجدول لـ:' : 'Scheduled:'}{' '}
                    {new Date(incomingOrder.scheduledFor).toLocaleString()}
                  </div>
                )}

                {/* Progress Bar */}
                <div className="w-full h-1.5 bg-amber-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-600 transition-all duration-1000"
                    style={{ width: `${(countdownSec / 30) * 100}%` }}
                  />
                </div>

                <div className="space-y-1">
                  <h3 className="font-extrabold text-base text-slate-900">
                    {lang === 'ar'
                      ? incomingOrder.storeNameAr
                      : incomingOrder.storeNameEn}{' '}
                    → {incomingOrder.customerName}
                  </h3>
                  <p className="text-xs text-slate-700">
                    📍 {incomingOrder.deliveryAddress}
                    {incomingOrder.deliveryDetails?.building
                      ? ` • ${lang === 'ar' ? 'عمارة' : 'Bldg'} ${
                          incomingOrder.deliveryDetails.building
                        }`
                      : ''}
                    {incomingOrder.deliveryDetails?.floor
                      ? ` • ${lang === 'ar' ? 'دور' : 'Fl'} ${
                          incomingOrder.deliveryDetails.floor
                        }`
                      : ''}
                  </p>
                  {incomingOrder.dispatchScore && (
                    <p className="text-xs font-bold text-amber-800">
                      ⚡{' '}
                      {lang === 'ar'
                        ? incomingOrder.dispatchScore.reasonAr
                        : incomingOrder.dispatchScore.reasonEn}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => handleRespond(incomingOrder.id, true)}
                    className="py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {lang === 'ar' ? 'قبول الطلب' : 'Accept Trip'}
                  </button>
                  <button
                    onClick={() => handleRespond(incomingOrder.id, false)}
                    className="py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow"
                  >
                    <XCircle className="w-4 h-4" />
                    {lang === 'ar' ? 'رفض (تحويل للأقرب)' : 'Decline & Cascade'}
                  </button>
                </div>
              </div>
            )}

            {/* Active Delivery Control Cockpit */}
            {activeOrder && (() => {
              const steps: Array<{ id: OrderStatus; ar: string; en: string }> = [
                { id: 'accepted', ar: 'للمتجر', en: 'To Store' },
                { id: 'picked_up', ar: 'استُلم', en: 'Picked Up' },
                { id: 'on_the_way', ar: 'في الطريق', en: 'En Route' },
                { id: 'delivered', ar: 'تم التسليم', en: 'Delivered' },
              ];
              const stageIdx =
                activeOrder.status === 'accepted' || activeOrder.status === 'preparing'
                  ? 0
                  : activeOrder.status === 'picked_up'
                  ? 1
                  : activeOrder.status === 'on_the_way'
                  ? 2
                  : 3;

              return (
                <div className="carto-cockpit-card bg-white rounded-[28px] border border-slate-200 p-5 space-y-4 animate-carto-up">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-mono font-bold text-slate-400">
                        {activeOrder.id}
                      </span>
                      <h3 className="font-extrabold text-lg text-slate-900">
                        {lang === 'ar'
                          ? activeOrder.storeNameAr
                          : activeOrder.storeNameEn}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                        {lang === 'ar'
                          ? ORDER_STATUS_LABELS[activeOrder.status].ar
                          : ORDER_STATUS_LABELS[activeOrder.status].en}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                          activeOrder.paymentMethod === 'cash'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-violet-100 text-violet-800'
                        }`}
                      >
                        {activeOrder.paymentMethod === 'cash'
                          ? `${lang === 'ar' ? '💵 تحصيل' : '💵 COD'} ${activeOrder.total}`
                          : lang === 'ar'
                          ? '✅ مدفوع'
                          : '✅ Paid'}
                      </span>
                    </div>
                  </div>

                  {/* 4-Step Visual Trip Stepper */}
                  <div className="grid grid-cols-4 gap-1.5 bg-slate-50 rounded-2xl p-2.5 border border-slate-200/80">
                    {steps.map((s, idx) => (
                      <div key={s.id} className="space-y-1 text-center">
                        <div
                          className={`h-2 rounded-full transition-all ${
                            idx < stageIdx
                              ? 'bg-emerald-600'
                              : idx === stageIdx
                              ? 'bg-violet-600 animate-pulse'
                              : 'bg-slate-200'
                          }`}
                        />
                        <div
                          className={`text-[10px] font-extrabold ${
                            idx <= stageIdx ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {lang === 'ar' ? s.ar : s.en}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Quick Captain Action Strip */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => setChatOpen(true)}
                      className="py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                      {lang === 'ar' ? 'محادثة' : 'Chat'} ({chatMessages.length})
                    </button>
                    {activeOrder.customerPhone ? (
                      <a
                        href={`tel:${activeOrder.customerPhone}`}
                        className="py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-extrabold flex items-center justify-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5 text-teal-600" />
                        {lang === 'ar' ? 'اتصال' : 'Call'}
                      </a>
                    ) : (
                      <div />
                    )}
                    <button
                      onClick={() => {
                        const next = !autoDriving;
                        if (next) setManualOverride(true);
                        setAutoDriving(next);
                      }}
                      className={`py-2.5 rounded-2xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                        autoDriving
                          ? 'bg-orange-500 text-white shadow'
                          : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {autoDriving ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          {lang === 'ar' ? 'إيقاف' : 'Pause'}
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" />
                          {lang === 'ar' ? 'سير GPS' : 'Auto GPS'}
                        </>
                      )}
                    </button>
                  </div>

                {/* Structured Address Details */}
                <div className="text-xs text-slate-700 space-y-1.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                  <div>
                    🏪{' '}
                    <strong>
                      {lang === 'ar'
                        ? activeOrder.storeAddressAr
                        : activeOrder.storeAddressEn}
                    </strong>
                  </div>
                  <div>
                    📍 <strong>{activeOrder.deliveryAddress}</strong> (
                    {activeOrder.customerName})
                  </div>
                  {activeOrder.deliveryDetails && (
                    <div className="text-teal-800 font-bold">
                      🏢{' '}
                      {[
                        activeOrder.deliveryDetails.building
                          ? `${lang === 'ar' ? 'عمارة' : 'Bldg'} ${
                              activeOrder.deliveryDetails.building
                            }`
                          : '',
                        activeOrder.deliveryDetails.floor
                          ? `${lang === 'ar' ? 'دور' : 'Floor'} ${
                              activeOrder.deliveryDetails.floor
                            }`
                          : '',
                        activeOrder.deliveryDetails.apartment
                          ? `${lang === 'ar' ? 'شقة' : 'Apt'} ${
                              activeOrder.deliveryDetails.apartment
                            }`
                          : '',
                        activeOrder.deliveryDetails.landmark || '',
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </div>
                  )}
                  {activeOrder.notes && (
                    <div className="text-amber-800">📝 {activeOrder.notes}</div>
                  )}
                  <div className="font-extrabold text-slate-900 pt-1">
                    💰 {lang === 'ar' ? 'المطلوب تحصيله' : 'Collect'}:{' '}
                    {activeOrder.total} {lang === 'ar' ? 'ج.م' : 'EGP'} (
                    {activeOrder.paymentMethod})
                  </div>
                </div>

                {/* Primary Thumb-Friendly Next-Step Action */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activeOrder.status === 'accepted' && (
                    <button
                      onClick={() => handleAdvanceStatus(activeOrder.id, 'preparing')}
                      className="py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-extrabold shadow-md active:scale-[0.98] transition"
                    >
                      {lang === 'ar'
                        ? 'وصلت المتجر (جاري التجهيز)'
                        : 'At Store (Preparing)'}
                    </button>
                  )}
                  {(activeOrder.status === 'accepted' ||
                    activeOrder.status === 'preparing') && (
                    <button
                      onClick={() => handleAdvanceStatus(activeOrder.id, 'picked_up')}
                      className="py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-extrabold shadow-md active:scale-[0.98] transition"
                    >
                      {lang === 'ar' ? '📦 تم استلام الطلب' : '📦 Mark Picked Up'}
                    </button>
                  )}
                  {activeOrder.status === 'picked_up' && (
                    <button
                      onClick={() => handleAdvanceStatus(activeOrder.id, 'on_the_way')}
                      className="py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs sm:text-sm font-extrabold shadow-md active:scale-[0.98] transition"
                    >
                      {lang === 'ar' ? '🛵 انطلقت للعميل' : '🛵 On The Way'}
                    </button>
                  )}
                  {(activeOrder.status === 'picked_up' ||
                    activeOrder.status === 'on_the_way') && (
                    <button
                      onClick={() => handleAdvanceStatus(activeOrder.id, 'delivered')}
                      className="py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-lg active:scale-[0.98] transition"
                    >
                      {lang === 'ar' ? '✅ تم التسليم للعميل' : '✅ Mark Delivered'}
                    </button>
                  )}
                </div>
              </div>
              );
            })()}

            {/* Live GPS Map */}
            <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                    <Route className="w-4 h-4 text-emerald-600" />
                    {lang === 'ar'
                      ? 'خريطة المسار الحي (انقر على الخريطة لتعديل موقعك)'
                      : 'Live Route Map (click anywhere to move your GPS)'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {driver.lat.toFixed(5)}, {driver.lng.toFixed(5)}
                    {distToTargetKm != null
                      ? ` • 🛣️ ${distToTargetKm} ${lang === 'ar' ? 'كم' : 'km'} ${targetLabel}${
                          etaToTargetMin ? ` (~${etaToTargetMin} ${lang === 'ar' ? 'د' : 'min'})` : ''
                        }${routeSourceText ? ` • ${routeSourceText}` : ''}`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {targetCoords && (
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&origin=${driver.lat},${driver.lng}&destination=${targetCoords.lat},${targetCoords.lng}&travelmode=driving`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'خرائط جوجل' : 'Google Maps'}
                    </a>
                  )}
                  <button
                    onClick={toggleRealGpsWatch}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                      watchingGps && !manualOverride
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {watchingGps && !manualOverride
                      ? lang === 'ar'
                        ? 'GPS المباشر يعمل'
                        : 'Live GPS Active'
                      : lang === 'ar'
                      ? 'تشغيل GPS المباشر'
                      : 'Resume Live GPS'}
                  </button>
                </div>
              </div>

              <CartoMap
                center={{ lat: driver.lat, lng: driver.lng }}
                markers={mapMarkers}
                polylines={routePolylines}
                onSelectPoint={(lat, lng) => {
                  setManualOverride(true);
                  updateGpsOnServer(
                    Number(lat.toFixed(6)),
                    Number(lng.toFixed(6)),
                    25,
                    'manual'
                  );
                }}
                heightClass="h-80"
              />

              {!incomingOrder && !activeOrder && (
                <div className="text-center py-2 text-xs text-slate-500 flex items-center justify-center gap-1.5">
                  <MapPin className="w-4 h-4 text-emerald-600" />
                  {lang === 'ar'
                    ? 'في انتظار أقرب طلب مناسب لموقعك الحالي...'
                    : 'Waiting for nearest matching delivery order...'}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'earnings' && (
          <EarningsDashboard
            lang={lang}
            driver={driver}
            summary={ledgerSummary}
            transactions={ledgerTransactions}
            settlements={settlements}
            payouts={payouts}
            availableForPayout={availablePayoutBalance}
            onOpenPayoutModal={() => setPayoutModalOpen(true)}
          />
        )}

        {tab === 'history' && (
          <div className="space-y-3 animate-carto-up">
            {historyOrders.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-white rounded-2xl border border-slate-200 p-3 text-center shadow-sm">
                  <div className="text-base font-extrabold text-slate-900">
                    {historyOrders.filter((o) => o.status === 'delivered').length}
                  </div>
                  <div className="text-[10px] font-bold text-slate-500">
                    {lang === 'ar' ? 'رحلات مكتملة' : 'Completed'}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3 text-center shadow-sm">
                  <div className="text-base font-extrabold text-emerald-700">
                    {Math.round(
                      historyOrders
                        .filter((o) => o.status === 'delivered')
                        .reduce((sum, o) => sum + o.deliveryFee + (o.tipAmount ?? 0), 0)
                    )}{' '}
                    EGP
                  </div>
                  <div className="text-[10px] font-bold text-slate-500">
                    {lang === 'ar' ? 'رسوم وإكراميات' : 'Fees + Tips'}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3 text-center shadow-sm">
                  <div className="text-base font-extrabold text-teal-700">
                    {Math.round(
                      historyOrders
                        .filter((o) => o.status === 'delivered')
                        .reduce((sum, o) => sum + (o.routeDistanceKm ?? 0), 0) * 10
                    ) / 10}{' '}
                    km
                  </div>
                  <div className="text-[10px] font-bold text-slate-500">
                    {lang === 'ar' ? 'المسافات' : 'Road Km'}
                  </div>
                </div>
              </div>
            )}

            {historyOrders.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                {lang === 'ar'
                  ? 'لا توجد رحلات مكتملة بعد'
                  : 'No completed deliveries yet'}
              </div>
            ) : (
              historyOrders.map((order) => (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-3 shadow-sm"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-400">
                      <span className="font-mono">{order.id}</span>
                      {order.routeDistanceKm != null && (
                        <span className="text-teal-700">• {order.routeDistanceKm} km</span>
                      )}
                    </div>
                    <div className="font-extrabold text-sm text-slate-900 truncate">
                      {lang === 'ar' ? order.storeNameAr : order.storeNameEn}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {order.deliveryAddress}
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <div className="font-extrabold text-sm text-emerald-700">
                      +{order.deliveryFee + (order.tipAmount ?? 0)}{' '}
                      {lang === 'ar' ? 'ج.م' : 'EGP'}
                    </div>
                    <span
                      className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        order.status === 'delivered'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {lang === 'ar'
                        ? ORDER_STATUS_LABELS[order.status].ar
                        : ORDER_STATUS_LABELS[order.status].en}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {/* In-Trip Customer Chat Modal */}
      {chatOpen && activeOrder && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[82vh]">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h4 className="font-extrabold text-sm text-slate-900">
                  {lang === 'ar'
                    ? `محادثة العميل (${activeOrder.customerName})`
                    : `Customer Chat (${activeOrder.customerName})`}
                </h4>
                <p className="text-[11px] text-slate-500">{activeOrder.id}</p>
              </div>
              <button
                onClick={() => setChatOpen(false)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50 min-h-[220px]">
              {chatMessages.map((m) => {
                const mine = m.senderId === driver.userId;
                return (
                  <div
                    key={m.id}
                    className={`flex ${mine ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs shadow-sm ${
                        mine
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="text-[10px] opacity-70 font-bold mb-0.5">
                        {m.senderName}
                      </div>
                      <div>{m.text}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-3 border-t border-slate-100 space-y-2 bg-white rounded-b-3xl">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {(lang === 'ar'
                  ? [
                      'وصلت المتجر وجاري استلام الطلب',
                      'أنا في الطريق إليك الآن',
                      'وصلت أمام العنوان',
                    ]
                  : [
                      'Arrived at store for pickup',
                      'On my way to you now',
                      'Arrived at your address',
                    ]
                ).map((q) => (
                  <button
                    key={q}
                    onClick={() => handleSendChat(q)}
                    className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-800 text-[11px] font-bold whitespace-nowrap"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendChat();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={lang === 'ar' ? 'اكتب رسالة للعميل...' : 'Message customer...'}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* Driver Payout / Cashout Modal */}
      {payoutModalOpen && (
        <div className="fixed inset-0 z-[1100] bg-[#111834]/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl max-h-[88vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-violet-100 text-violet-700 flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">
                    {lang === 'ar' ? 'سحب أرباح الكابتن' : 'Rider Earnings Cashout'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'ar'
                      ? `الرصيد المتاح للسحب: ${availablePayoutBalance} ج.م`
                      : `Available for payout: ${availablePayoutBalance} EGP`}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPayoutModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {ledgerSummary && (
              <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300 font-bold">
                    {lang === 'ar' ? 'صافي حساب التسوية الحالي' : 'Net Accounting Balance'}
                  </span>
                  <span
                    className={`font-extrabold text-base ${
                      ledgerSummary.netBalanceEgp >= 0 ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {ledgerSummary.netBalanceEgp > 0 ? '+' : ''}
                    {ledgerSummary.netBalanceEgp} EGP
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-[11px]">
                  <div>
                    <div className="text-slate-400">{lang === 'ar' ? 'أرباح + إكرامية' : 'Earnings'}</div>
                    <div className="font-bold text-emerald-300">
                      {Math.round((ledgerSummary.unsettledEarningsEgp + ledgerSummary.unsettledTipsEgp) * 100) / 100} EGP
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">{lang === 'ar' ? 'كاش محصّل' : 'Cash COD'}</div>
                    <div className="font-bold text-amber-300">
                      {ledgerSummary.unsettledCashCollectedEgp} EGP
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">{lang === 'ar' ? 'المسافة' : 'Road Km'}</div>
                    <div className="font-bold text-teal-300">
                      {ledgerSummary.totalRoadKm} km
                    </div>
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleRequestPayout} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={50}
                  required
                  placeholder={lang === 'ar' ? 'المبلغ (الحد الأدنى 50)' : 'Amount (min 50)'}
                  value={payoutForm.amount}
                  onChange={(e) =>
                    setPayoutForm({ ...payoutForm, amount: Number(e.target.value) })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200 font-bold"
                />
                <select
                  value={payoutForm.method}
                  onChange={(e) =>
                    setPayoutForm({
                      ...payoutForm,
                      method: e.target.value as DriverPayout['method'],
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-slate-200 font-bold"
                >
                  <option value="instapay">InstaPay</option>
                  <option value="vodafone_cash">Vodafone Cash</option>
                  <option value="bank">{lang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}</option>
                </select>
              </div>
              <input
                type="text"
                placeholder={
                  lang === 'ar'
                    ? 'رقم المحفظة / حساب InstaPay (اختياري)'
                    : 'InstaPay / Wallet handle (optional)'
                }
                value={payoutForm.note}
                onChange={(e) => setPayoutForm({ ...payoutForm, note: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
              />
              <button
                type="submit"
                disabled={availablePayoutBalance < 50}
                className="w-full py-3 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white font-extrabold disabled:opacity-40"
              >
                {lang === 'ar' ? 'إرسال طلب السحب' : 'Request Cashout'}
              </button>
            </form>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-xs font-extrabold text-slate-700">
                {lang === 'ar' ? 'سجل طلبات السحب' : 'Payout History'}
              </div>
              {payouts.length === 0 ? (
                <div className="text-xs text-slate-400 text-center py-3">
                  {lang === 'ar' ? 'لا توجد طلبات سحب سابقة' : 'No payout requests yet'}
                </div>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {payouts.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                    >
                      <div>
                        <div className="font-extrabold text-slate-800">
                          {p.amount} EGP • {p.method}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {p.id} • {new Date(p.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
                          p.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-700'
                            : p.status === 'rejected'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {settlements.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-xs font-extrabold text-slate-700">
                  {lang === 'ar' ? 'التسويات الأسبوعية / الشهرية' : 'Weekly / Monthly Settlements'}
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {settlements.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-violet-50 border border-violet-100 text-xs"
                    >
                      <div>
                        <div className="font-extrabold text-violet-950">
                          {s.id} • {s.cycle}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {s.periodStart.slice(0, 10)} → {s.periodEnd.slice(0, 10)} ({s.orderCount} {lang === 'ar' ? 'طلبات' : 'orders'})
                        </div>
                      </div>
                      <span className="font-extrabold text-slate-900">
                        {s.netSettlementEgp > 0 ? '+' : ''}
                        {s.netSettlementEgp} EGP
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Floating Mobile Captain Dock */}
      <nav className="sm:hidden fixed bottom-3 inset-x-3 z-40 rounded-3xl bg-[#0D132B]/95 backdrop-blur-xl border border-emerald-400/25 shadow-[0_18px_40px_-8px_rgba(13,19,43,0.65)] pb-safe">
        <div className="grid grid-cols-3 py-1.5 px-1.5">
          {(
            [
              {
                id: 'active',
                label: lang === 'ar' ? 'الرادار والرحلة' : 'Trip',
                icon: Radar,
                dot: Boolean(incomingOrder || activeOrder),
              },
              {
                id: 'earnings',
                label: lang === 'ar' ? 'الأرباح والحساب' : 'Earnings',
                icon: Wallet,
                dot: false,
              },
              {
                id: 'history',
                label: lang === 'ar' ? 'السجل' : 'History',
                icon: History,
                dot: false,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex flex-col items-center justify-center py-1 text-[10px] font-extrabold transition ${
                  active ? 'text-emerald-300' : 'text-slate-400'
                }`}
              >
                <span
                  className={`flex items-center justify-center w-10 h-8 rounded-2xl mb-0.5 transition-all ${
                    active
                      ? '-translate-y-1 bg-gradient-to-br from-emerald-500 to-teal-400 text-slate-950 shadow-lg'
                      : ''
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span>{item.label}</span>
                {item.dot && (
                  <span className="absolute top-0.5 end-6 w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
