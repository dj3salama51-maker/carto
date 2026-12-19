import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  PlusCircle,
  RefreshCw,
  Route,
  Save,
  Sliders,
  Truck,
  Wallet,
} from 'lucide-react';
import {
  DEFAULT_CAIRO_CENTER,
  DEFAULT_PRICING_RULES,
  type DeliveryPriceEstimate,
  type DeliveryPricingRules,
  type DriverAccountSummary,
  type DriverLedgerTransaction,
  type DriverSettlement,
  type DriverSettlementPreview,
  type GoogleRoutingStatus,
  type LanguageCode,
  type SettlementCycle,
  type SettlementPaymentMethod,
  type Store,
} from '@carto/shared';
import { apiRequest } from '../api';
import { CartoMap, type MapMarker } from './CartoMap';

interface AccountingPricingPanelProps {
  token: string;
  lang: LanguageCode;
  stores: Store[];
  onNotify: (msg: string) => void;
  refreshSignal?: number;
}

type SubTab = 'rules' | 'drivers' | 'settlements' | 'ledger';

function toDateInputValue(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPresetRange(
  preset: 'this_week' | 'last_week' | 'this_month' | 'last_month'
): { start: string; end: string; cycle: SettlementCycle } {
  const now = new Date();
  if (preset === 'this_week') {
    const start = new Date(now);
    start.setDate(now.getDate() - now.getDay());
    return { start: toDateInputValue(start), end: toDateInputValue(now), cycle: 'weekly' };
  }
  if (preset === 'last_week') {
    const end = new Date(now);
    end.setDate(now.getDate() - now.getDay() - 1);
    const start = new Date(end);
    start.setDate(end.getDate() - 6);
    return { start: toDateInputValue(start), end: toDateInputValue(end), cycle: 'weekly' };
  }
  if (preset === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: toDateInputValue(start), end: toDateInputValue(now), cycle: 'monthly' };
  }
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 0);
  return { start: toDateInputValue(start), end: toDateInputValue(end), cycle: 'monthly' };
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function AccountingPricingPanel({
  token,
  lang,
  stores,
  onNotify,
  refreshSignal = 0,
}: AccountingPricingPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>('drivers');
  const [loading, setLoading] = useState(false);

  const [rulesForm, setRulesForm] = useState<DeliveryPricingRules>(DEFAULT_PRICING_RULES);
  const [savingRules, setSavingRules] = useState(false);
  const [googleRouting, setGoogleRouting] = useState<GoogleRoutingStatus>({
    enabled: false,
    maskedKey: '',
  });
  const [googleKeyInput, setGoogleKeyInput] = useState('');
  const [savingGoogleKey, setSavingGoogleKey] = useState(false);

  const [driverSummaries, setDriverSummaries] = useState<DriverAccountSummary[]>([]);
  const [transactions, setTransactions] = useState<DriverLedgerTransaction[]>([]);
  const [settlements, setSettlements] = useState<DriverSettlement[]>([]);

  // Live Road Route Simulator state
  const [simStoreId, setSimStoreId] = useState<string>('');
  const [simToLat, setSimToLat] = useState<number>(DEFAULT_CAIRO_CENTER.lat + 0.025);
  const [simToLng, setSimToLng] = useState<number>(DEFAULT_CAIRO_CENTER.lng + 0.022);
  const [simEstimate, setSimEstimate] = useState<DeliveryPriceEstimate | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  // Adjustment Form
  const [adjForm, setAdjForm] = useState<{
    driverId: string;
    type: 'bonus' | 'deduction';
    amountEgp: number;
    descriptionAr: string;
  }>({
    driverId: '',
    type: 'bonus',
    amountEgp: 50,
    descriptionAr: '',
  });
  const [savingAdj, setSavingAdj] = useState(false);

  // Weekly / Monthly Settlement Builder
  const initialRange = useMemo(() => getPresetRange('this_week'), []);
  const [stlForm, setStlForm] = useState<{
    driverId: string;
    cycle: SettlementCycle;
    periodStart: string;
    periodEnd: string;
    includeAllPrior: boolean;
    method: SettlementPaymentMethod;
    referenceCode: string;
    notes: string;
  }>({
    driverId: '',
    cycle: initialRange.cycle,
    periodStart: initialRange.start,
    periodEnd: initialRange.end,
    includeAllPrior: true,
    method: 'instapay',
    referenceCode: '',
    notes: '',
  });
  const [stlPreview, setStlPreview] = useState<DriverSettlementPreview | null>(null);
  const [stlBusy, setStlBusy] = useState(false);

  // Ledger filters
  const [txDriverFilter, setTxDriverFilter] = useState<string>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | 'unsettled' | 'settled'>('all');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        rules: DeliveryPricingRules;
        googleRouting?: GoogleRoutingStatus;
        driverSummaries: DriverAccountSummary[];
        recentTransactions: DriverLedgerTransaction[];
        settlements: DriverSettlement[];
      }>('/api/admin/accounting/overview', {}, token);
      setRulesForm(res.rules);
      if (res.googleRouting) setGoogleRouting(res.googleRouting);
      setDriverSummaries(res.driverSummaries);
      setTransactions(res.recentTransactions);
      setSettlements(res.settlements);
      if (res.driverSummaries.length > 0) {
        setAdjForm((f) => (f.driverId ? f : { ...f, driverId: res.driverSummaries[0].driverId }));
        setStlForm((f) => (f.driverId ? f : { ...f, driverId: res.driverSummaries[0].driverId }));
      }
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, onNotify]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, refreshSignal]);

  useEffect(() => {
    if (!simStoreId && stores.length > 0) {
      setSimStoreId(stores[0].id);
      setSimToLat(stores[0].lat + 0.024);
      setSimToLng(stores[0].lng + 0.02);
    }
  }, [stores, simStoreId]);

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRules(true);
    try {
      const res = await apiRequest<{ rules: DeliveryPricingRules }>(
        '/api/admin/pricing/rules',
        {
          method: 'PUT',
          body: JSON.stringify(rulesForm),
        },
        token
      );
      setRulesForm(res.rules);
      onNotify(
        lang === 'ar'
          ? 'تم حفظ قواعد تسعير التوصيل والعمولات بنجاح'
          : 'Delivery pricing & commission rules saved'
      );
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSavingRules(false);
    }
  };

  const handleSaveGoogleKey = async (apiKeyValue: string) => {
    setSavingGoogleKey(true);
    try {
      const res = await apiRequest<{ googleRouting: GoogleRoutingStatus }>(
        '/api/admin/pricing/google-key',
        { method: 'PUT', body: JSON.stringify({ apiKey: apiKeyValue }) },
        token
      );
      setGoogleRouting(res.googleRouting);
      setGoogleKeyInput('');
      onNotify(
        res.googleRouting.enabled
          ? lang === 'ar'
            ? 'تم تفعيل محرك مسارات جوجل (Google Routes Traffic-Aware) بنجاح!'
            : 'Google Routes API enabled!'
          : lang === 'ar'
          ? 'تم مسح مفتاح Google — يعمل الآن على OSRM أسرع مسار'
          : 'Google key cleared — using OSRM fastest routing'
      );
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSavingGoogleKey(false);
    }
  };

  const handleRunSimulator = async () => {
    const selectedStore = stores.find((s) => s.id === simStoreId) ?? stores[0] ?? null;
    setSimLoading(true);
    try {
      const body = selectedStore
        ? { storeId: selectedStore.id, toLat: simToLat, toLng: simToLng, includeGeometry: true }
        : {
            fromLat: DEFAULT_CAIRO_CENTER.lat,
            fromLng: DEFAULT_CAIRO_CENTER.lng,
            toLat: simToLat,
            toLng: simToLng,
            includeGeometry: true,
          };
      const res = await apiRequest<{ estimate: DeliveryPriceEstimate }>(
        '/api/pricing/estimate',
        { method: 'POST', body: JSON.stringify(body) },
        token
      );
      setSimEstimate(res.estimate);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSimLoading(false);
    }
  };

  const handleAddAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjForm.driverId || !adjForm.descriptionAr.trim()) return;
    setSavingAdj(true);
    try {
      await apiRequest(
        '/api/admin/accounting/adjustment',
        { method: 'POST', body: JSON.stringify(adjForm) },
        token
      );
      setAdjForm((f) => ({ ...f, descriptionAr: '' }));
      await loadOverview();
      onNotify(
        lang === 'ar'
          ? 'تم تسجيل المعاملة المالية في حساب الكابتن بنجاح'
          : 'Ledger adjustment recorded'
      );
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSavingAdj(false);
    }
  };

  const handlePreviewSettlement = async () => {
    if (!stlForm.driverId) return;
    setStlBusy(true);
    try {
      const res = await apiRequest<{ preview: DriverSettlementPreview }>(
        '/api/admin/accounting/settlements/preview',
        {
          method: 'POST',
          body: JSON.stringify({
            driverId: stlForm.driverId,
            cycle: stlForm.cycle,
            periodStart: stlForm.periodStart,
            periodEnd: stlForm.periodEnd,
            includeAllPrior: stlForm.includeAllPrior,
          }),
        },
        token
      );
      setStlPreview(res.preview);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setStlBusy(false);
    }
  };

  const handleConfirmSettlement = async () => {
    if (!stlForm.driverId) return;
    setStlBusy(true);
    try {
      const res = await apiRequest<{
        settlement: DriverSettlement;
        settledTransactionCount: number;
      }>(
        '/api/admin/accounting/settlements',
        {
          method: 'POST',
          body: JSON.stringify(stlForm),
        },
        token
      );
      setStlPreview(null);
      setStlForm((f) => ({ ...f, referenceCode: '', notes: '' }));
      await loadOverview();
      onNotify(
        lang === 'ar'
          ? `تمت التسوية ${res.settlement.id} بنجاح (${res.settledTransactionCount} معاملة)`
          : `Settlement ${res.settlement.id} completed (${res.settledTransactionCount} transactions)`
      );
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setStlBusy(false);
    }
  };

  const fleetTotals = useMemo(() => {
    return driverSummaries.reduce(
      (acc, d) => ({
        netOwedToDrivers:
          acc.netOwedToDrivers + (d.netBalanceEgp > 0 ? d.netBalanceEgp : 0),
        netCashWithDrivers:
          acc.netCashWithDrivers + (d.netBalanceEgp < 0 ? Math.abs(d.netBalanceEgp) : 0),
        cashCollected: acc.cashCollected + d.unsettledCashCollectedEgp,
        platformCommission: acc.platformCommission + d.unsettledPlatformFeeEgp,
        totalRoadKm: acc.totalRoadKm + d.totalRoadKm,
      }),
      {
        netOwedToDrivers: 0,
        netCashWithDrivers: 0,
        cashCollected: 0,
        platformCommission: 0,
        totalRoadKm: 0,
      }
    );
  }, [driverSummaries]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (txDriverFilter !== 'all' && t.driverId !== txDriverFilter) return false;
      if (txStatusFilter !== 'all' && t.status !== txStatusFilter) return false;
      return true;
    });
  }, [transactions, txDriverFilter, txStatusFilter]);

  const simStore = stores.find((s) => s.id === simStoreId) ?? stores[0] ?? null;
  const simOrigin = simStore
    ? { lat: simStore.lat, lng: simStore.lng }
    : DEFAULT_CAIRO_CENTER;
  const simMarkers: MapMarker[] = [
    {
      id: 'sim-store',
      lat: simOrigin.lat,
      lng: simOrigin.lng,
      label: simStore ? (lang === 'ar' ? simStore.nameAr : simStore.nameEn) : 'Origin',
      emoji: '🏪',
      color: '#4F46E5',
    },
    {
      id: 'sim-dest',
      lat: simToLat,
      lng: simToLng,
      label: lang === 'ar' ? 'نقطة العميل' : 'Customer Dropoff',
      emoji: '📍',
      color: '#0D9488',
      pulse: true,
    },
  ];

  const txTypeLabel = (type: DriverLedgerTransaction['type']) => {
    const map: Record<DriverLedgerTransaction['type'], { ar: string; en: string; cls: string }> = {
      delivery_earning: { ar: 'أرباح توصيل', en: 'Delivery Share', cls: 'bg-emerald-100 text-emerald-800' },
      tip_earning: { ar: 'إكرامية 100%', en: 'Tip 100%', cls: 'bg-violet-100 text-violet-800' },
      cash_collected: { ar: 'تحصيل كاش', en: 'Cash COD', cls: 'bg-amber-100 text-amber-800' },
      bonus: { ar: 'مكافأة', en: 'Bonus', cls: 'bg-teal-100 text-teal-800' },
      deduction: { ar: 'خصم إداري', en: 'Deduction', cls: 'bg-rose-100 text-rose-800' },
      settlement_payout: { ar: 'قيد تسوية', en: 'Settlement', cls: 'bg-slate-900 text-white' },
    };
    return map[type];
  };

  return (
    <div className="space-y-5">
      {/* Fleet Financial KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm">
          <div className="text-[11px] font-bold text-slate-500">
            {lang === 'ar' ? 'مستحق للدليفري (صافي دائن)' : 'Payable to Drivers'}
          </div>
          <div className="text-xl font-extrabold text-emerald-700 mt-1">
            {Math.round(fleetTotals.netOwedToDrivers * 100) / 100} {lang === 'ar' ? 'ج.م' : 'EGP'}
          </div>
        </div>
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm">
          <div className="text-[11px] font-bold text-slate-500">
            {lang === 'ar' ? 'كاش مستحق توريده للشركة' : 'Cash Owed by Drivers'}
          </div>
          <div className="text-xl font-extrabold text-amber-700 mt-1">
            {Math.round(fleetTotals.netCashWithDrivers * 100) / 100} {lang === 'ar' ? 'ج.م' : 'EGP'}
          </div>
        </div>
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm">
          <div className="text-[11px] font-bold text-slate-500">
            {lang === 'ar' ? 'عمولة المنصة (غير مسوّاة)' : 'Unsettled Platform Commission'}
          </div>
          <div className="text-xl font-extrabold text-violet-700 mt-1">
            {Math.round(fleetTotals.platformCommission * 100) / 100} {lang === 'ar' ? 'ج.م' : 'EGP'}
          </div>
        </div>
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm">
          <div className="text-[11px] font-bold text-slate-500">
            {lang === 'ar' ? 'إجمالي المسافات الفعلية' : 'Total Road Distance'}
          </div>
          <div className="text-xl font-extrabold text-slate-900 mt-1">
            {Math.round(fleetTotals.totalRoadKm * 100) / 100} {lang === 'ar' ? 'كم' : 'km'}
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl border border-slate-200 p-2 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'drivers', ar: `حسابات الكباتن (${driverSummaries.length})`, en: `Driver Accounts (${driverSummaries.length})`, icon: Truck },
              { id: 'rules', ar: 'قواعد التسعير والمسار الفعلي', en: 'Pricing Rules & Route Engine', icon: Sliders },
              { id: 'settlements', ar: `التسوية الأسبوعية والشهرية (${settlements.length})`, en: `Weekly/Monthly Settlements (${settlements.length})`, icon: Calendar },
              { id: 'ledger', ar: `سجل المعاملات (${transactions.length})`, en: `All Transactions (${transactions.length})`, icon: FileSpreadsheet },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${
                  subTab === item.id
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {lang === 'ar' ? item.ar : item.en}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={loadOverview}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {lang === 'ar' ? 'تحديث' : 'Refresh'}
        </button>
      </div>

      {/* SUBTAB 1: PRICING RULES & ROAD ROUTE SIMULATOR */}
      {subTab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleSaveRules}
            className="lg:col-span-6 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
              <Calculator className="w-4 h-4 text-violet-600" />
              {lang === 'ar'
                ? 'قواعد حساب أسعار التوصيل والعمولات'
                : 'Delivery Pricing & Driver Commission Rules'}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'سعر الفتحة الأساسي (ج.م)' : 'Base Fee (EGP)'}
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={rulesForm.baseFeeEgp}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, baseFeeEgp: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'المسافة المشمولة في الفتحة (كم)' : 'Included Base Km'}
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={rulesForm.includedBaseKm}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, includedBaseKm: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'سعر كل كم إضافي (ج.م)' : 'Extra Rate / Km (EGP)'}
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={rulesForm.perKmFeeEgp}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, perKmFeeEgp: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'نسبة الكابتن % من رسوم التوصيل' : 'Driver Share (%)'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="1"
                  value={rulesForm.driverSharePct}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, driverSharePct: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-emerald-700"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'الحد الأدنى للتوصيل (ج.م)' : 'Minimum Fee (EGP)'}
                </span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={rulesForm.minFeeEgp}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, minFeeEgp: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'الحد الأقصى للتوصيل (0 = بدون)' : 'Max Fee Cap (0 = none)'}
                </span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={rulesForm.maxFeeEgp}
                  onChange={(e) =>
                    setRulesForm({ ...rulesForm, maxFeeEgp: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'بونص ثابت للكابتن / رحلة' : 'Fixed Driver Bonus / Trip'}
                </span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={rulesForm.driverFixedBonusEgp}
                  onChange={(e) =>
                    setRulesForm({
                      ...rulesForm,
                      driverFixedBonusEgp: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'معامل الطرق الاحتياطي' : 'Road Fallback Multiplier'}
                </span>
                <input
                  type="number"
                  min={1}
                  max={2.5}
                  step="0.02"
                  value={rulesForm.roadFallbackFactor}
                  onChange={(e) =>
                    setRulesForm({
                      ...rulesForm,
                      roadFallbackFactor: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'دورة التسوية الافتراضية' : 'Default Settlement Cycle'}
                </span>
                <select
                  value={rulesForm.settlementCycleDefault}
                  onChange={(e) =>
                    setRulesForm({
                      ...rulesForm,
                      settlementCycleDefault: e.target.value as 'weekly' | 'monthly',
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-slate-50"
                >
                  <option value="weekly">{lang === 'ar' ? 'أسبوعية (Weekly)' : 'Weekly'}</option>
                  <option value="monthly">{lang === 'ar' ? 'شهرية (Monthly)' : 'Monthly'}</option>
                </select>
              </label>

              <label className="flex items-center gap-2 pt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rulesForm.applyStoreBaseOverride}
                  onChange={(e) =>
                    setRulesForm({
                      ...rulesForm,
                      applyStoreBaseOverride: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-violet-600"
                />
                <span className="font-bold text-slate-700">
                  {lang === 'ar'
                    ? 'اعتماد سعر فتحة المتجر الخاص إن وُجد'
                    : 'Allow per-store base fee override'}
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={savingRules}
              className="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4 text-emerald-400" />
              {lang === 'ar' ? 'حفظ قواعد التسعير والحسابات' : 'Save Pricing & Commission Rules'}
            </button>
          </form>

          {/* Live Road Route Simulator + Google Routes Key Config */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-900">
                  🗺️{' '}
                  {lang === 'ar'
                    ? 'محرك Google Maps للمسارات الأفضل والأسرع'
                    : 'Google Routes API (Traffic-Aware Fastest)'}
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                    googleRouting.enabled
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {googleRouting.enabled
                    ? `Google Traffic-Aware (${googleRouting.maskedKey}) ✅`
                    : lang === 'ar'
                    ? 'OSRM بديل (أضف مفتاح Google Routes)'
                    : 'OSRM Fallback (Add Google Key)'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  value={googleKeyInput}
                  onChange={(e) => setGoogleKeyInput(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'الصق Google Maps API Key (Routes API)'
                      : 'Paste Google Maps Routes API Key (AIza...)'
                  }
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={savingGoogleKey || !googleKeyInput.trim()}
                  onClick={() => handleSaveGoogleKey(googleKeyInput)}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold disabled:opacity-40"
                >
                  {lang === 'ar' ? 'تفعيل جوجل' : 'Save Google Key'}
                </button>
                {googleRouting.enabled && (
                  <button
                    type="button"
                    disabled={savingGoogleKey}
                    onClick={() => handleSaveGoogleKey('')}
                    className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold border border-rose-200"
                  >
                    {lang === 'ar' ? 'إلغاء' : 'Clear'}
                  </button>
                )}
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
                <Route className="w-4 h-4 text-teal-600" />
                {lang === 'ar'
                  ? 'محاكي المسار الفعلي عبر الطرق (OSRM)'
                  : 'Live Road Route & Price Simulator'}
              </div>
              <button
                type="button"
                onClick={handleRunSimulator}
                disabled={simLoading}
                className="px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold"
              >
                {simLoading
                  ? '...'
                  : lang === 'ar'
                  ? 'احسب المسار والسعر'
                  : 'Calculate Route & Fee'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <select
                value={simStoreId}
                onChange={(e) => setSimStoreId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 font-bold bg-slate-50"
              >
                {stores.length === 0 && (
                  <option value="">{lang === 'ar' ? 'مركز القاهرة' : 'Cairo Center'}</option>
                )}
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {lang === 'ar' ? s.nameAr : s.nameEn}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.0001"
                value={simToLat}
                onChange={(e) => setSimToLat(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-200 font-mono"
              />
              <input
                type="number"
                step="0.0001"
                value={simToLng}
                onChange={(e) => setSimToLng(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-200 font-mono"
              />
            </div>

            <p className="text-[11px] text-slate-500">
              {lang === 'ar'
                ? 'اضغط على أي نقطة على الخريطة لتحديد وجهة العميل، ثم اضغط "احسب المسار والسعر":'
                : 'Click anywhere on the map to set customer destination, then calculate:'}
            </p>

            <CartoMap
              center={simOrigin}
              markers={simMarkers}
              polylines={
                simEstimate?.route.geometry ? [simEstimate.route.geometry] : undefined
              }
              heightClass="h-56"
              onSelectPoint={(lat, lng) => {
                setSimToLat(Number(lat.toFixed(5)));
                setSimToLng(Number(lng.toFixed(5)));
              }}
            />

            {simEstimate && (
              <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-teal-300">
                    🛣️ {lang === 'ar' ? 'المسافة الفعلية:' : 'Road Distance:'}{' '}
                    {simEstimate.route.distanceKm} km ({simEstimate.route.durationMinutes}{' '}
                    {lang === 'ar' ? 'دقيقة' : 'min'})
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-white/10 text-[10px]">
                    {simEstimate.route.source === 'google_routes'
                      ? 'Google Traffic-Aware Fastest'
                      : simEstimate.route.source === 'osrm'
                      ? 'OSRM Fastest Road'
                      : 'Road Estimate Fallback'}{' '}
                    {simEstimate.route.alternativeCount
                      ? `(${simEstimate.route.alternativeCount} routes) `
                      : ''}
                    • {lang === 'ar' ? 'خط مستقيم:' : 'Direct:'}{' '}
                    {simEstimate.route.straightLineKm} km
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/15">
                  <div>
                    <div className="text-[10px] text-slate-400">
                      {lang === 'ar' ? 'رسوم التوصيل للعميل' : 'Customer Fee'}
                    </div>
                    <div className="font-extrabold text-sm text-white">
                      {simEstimate.breakdown.deliveryFeeEgp} EGP
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">
                      {lang === 'ar' ? 'صافي ربح الكابتن' : 'Driver Payout'}
                    </div>
                    <div className="font-extrabold text-sm text-emerald-400">
                      {simEstimate.breakdown.driverPayoutEgp} EGP
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">
                      {lang === 'ar' ? 'عمولة المنصة' : 'Platform Share'}
                    </div>
                    <div className="font-extrabold text-sm text-violet-300">
                      {simEstimate.breakdown.platformFeeEgp} EGP
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: DRIVER ACCOUNTS & ADJUSTMENTS */}
      {subTab === 'drivers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3 overflow-x-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <Wallet className="w-4 h-4 text-violet-600" />
                {lang === 'ar' ? 'كشف حساب كل دليفري' : 'Driver Account Balances'}
              </h3>
            </div>

            {driverSummaries.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">
                {lang === 'ar' ? 'لا يوجد سائقو توصيل مسجلون بعد' : 'No drivers found'}
              </div>
            ) : (
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 text-start">{lang === 'ar' ? 'الكابتن' : 'Driver'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'رحلات / كم' : 'Trips / Km'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'أرباح + إكرامية' : 'Earnings'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'كاش محصّل' : 'Cash COD'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'صافي الحساب' : 'Net Balance'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'تسوية' : 'Settle'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {driverSummaries.map((d) => (
                    <tr key={d.driverId} className="hover:bg-slate-50">
                      <td className="py-3">
                        <div className="font-extrabold text-slate-900">{d.driverName}</div>
                        <div className="text-[11px] text-slate-400">{d.phone}</div>
                      </td>
                      <td className="py-3">
                        <div className="font-bold">{d.completedTrips} {lang === 'ar' ? 'رحلة' : 'trips'}</div>
                        <div className="text-[11px] text-teal-700">{d.totalRoadKm} km</div>
                      </td>
                      <td className="py-3 font-bold text-emerald-700">
                        {Math.round((d.unsettledEarningsEgp + d.unsettledTipsEgp + d.unsettledAdjustmentsEgp) * 100) / 100}{' '}
                        EGP
                      </td>
                      <td className="py-3 font-bold text-amber-700">
                        {d.unsettledCashCollectedEgp} EGP
                      </td>
                      <td className="py-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-extrabold text-[11px] ${
                            d.direction === 'company_pays_driver'
                              ? 'bg-emerald-100 text-emerald-800'
                              : d.direction === 'driver_pays_company'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {d.netBalanceEgp > 0 ? '+' : ''}
                          {d.netBalanceEgp} EGP
                        </span>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {d.direction === 'company_pays_driver'
                            ? lang === 'ar'
                              ? 'مستحق للكابتن'
                              : 'Owed to driver'
                            : d.direction === 'driver_pays_company'
                            ? lang === 'ar'
                              ? 'مستحق على الكابتن'
                              : 'Driver owes company'
                            : lang === 'ar'
                            ? 'متوازن'
                            : 'Balanced'}
                        </div>
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() => {
                            setStlForm((f) => ({ ...f, driverId: d.driverId }));
                            setSubTab('settlements');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-violet-700 text-white text-[11px] font-extrabold transition"
                        >
                          {lang === 'ar' ? 'تسوية' : 'Settle'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Bonus / Deduction Card */}
          <form
            onSubmit={handleAddAdjustment}
            className="lg:col-span-4 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3"
          >
            <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
              <PlusCircle className="w-4 h-4 text-teal-600" />
              {lang === 'ar' ? 'إضافة مكافأة أو خصم لكابتن' : 'Manual Bonus / Deduction'}
            </div>

            <select
              value={adjForm.driverId}
              onChange={(e) => setAdjForm({ ...adjForm, driverId: e.target.value })}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
            >
              {driverSummaries.map((d) => (
                <option key={d.driverId} value={d.driverId}>
                  {d.driverName} ({d.netBalanceEgp} EGP)
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAdjForm({ ...adjForm, type: 'bonus' })}
                className={`py-2 rounded-xl text-xs font-extrabold border ${
                  adjForm.type === 'bonus'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                + {lang === 'ar' ? 'مكافأة / رصيد' : 'Bonus'}
              </button>
              <button
                type="button"
                onClick={() => setAdjForm({ ...adjForm, type: 'deduction' })}
                className={`py-2 rounded-xl text-xs font-extrabold border ${
                  adjForm.type === 'deduction'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                - {lang === 'ar' ? 'خصم / تسديد' : 'Deduction'}
              </button>
            </div>

            <input
              type="number"
              min={1}
              step="0.5"
              required
              value={adjForm.amountEgp}
              onChange={(e) => setAdjForm({ ...adjForm, amountEgp: Number(e.target.value) })}
              placeholder={lang === 'ar' ? 'المبلغ (ج.م)' : 'Amount (EGP)'}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold"
            />

            <input
              type="text"
              required
              value={adjForm.descriptionAr}
              onChange={(e) => setAdjForm({ ...adjForm, descriptionAr: e.target.value })}
              placeholder={lang === 'ar' ? 'السبب / الوصف...' : 'Reason / description...'}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs"
            />

            <button
              type="submit"
              disabled={savingAdj || !adjForm.driverId}
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold disabled:opacity-50"
            >
              {lang === 'ar' ? 'تسجيل في حساب الكابتن' : 'Record Adjustment'}
            </button>
          </form>
        </div>
      )}

      {/* SUBTAB 3: WEEKLY & MONTHLY SETTLEMENTS */}
      {subTab === 'settlements' && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
                <ArrowLeftRight className="w-4 h-4 text-violet-600" />
                {lang === 'ar'
                  ? 'إنشاء تسوية أسبوعية أو شهرية لكابتن'
                  : 'Weekly / Monthly Driver Settlement Engine'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'this_week', ar: 'هذا الأسبوع', en: 'This Week' },
                    { id: 'last_week', ar: 'الأسبوع الماضي', en: 'Last Week' },
                    { id: 'this_month', ar: 'هذا الشهر', en: 'This Month' },
                    { id: 'last_month', ar: 'الشهر الماضي', en: 'Last Month' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      const r = getPresetRange(p.id);
                      setStlForm((f) => ({
                        ...f,
                        cycle: r.cycle,
                        periodStart: r.start,
                        periodEnd: r.end,
                      }));
                      setStlPreview(null);
                    }}
                    className="px-2.5 py-1 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-800 text-[11px] font-bold border border-violet-200"
                  >
                    {lang === 'ar' ? p.ar : p.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'اختر الكابتن' : 'Select Driver'}
                </span>
                <select
                  value={stlForm.driverId}
                  onChange={(e) => {
                    setStlForm({ ...stlForm, driverId: e.target.value });
                    setStlPreview(null);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-slate-50"
                >
                  {driverSummaries.map((d) => (
                    <option key={d.driverId} value={d.driverId}>
                      {d.driverName} ({d.netBalanceEgp} EGP)
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'نوع التسوية' : 'Settlement Cycle'}
                </span>
                <select
                  value={stlForm.cycle}
                  onChange={(e) =>
                    setStlForm({
                      ...stlForm,
                      cycle: e.target.value as SettlementCycle,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-slate-50"
                >
                  <option value="weekly">{lang === 'ar' ? 'أسبوعية' : 'Weekly'}</option>
                  <option value="monthly">{lang === 'ar' ? 'شهرية' : 'Monthly'}</option>
                  <option value="custom">{lang === 'ar' ? 'فترة مخصصة' : 'Custom'}</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'من تاريخ' : 'Period Start'}
                </span>
                <input
                  type="date"
                  value={stlForm.periodStart}
                  onChange={(e) => {
                    setStlForm({ ...stlForm, periodStart: e.target.value });
                    setStlPreview(null);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'إلى تاريخ' : 'Period End'}
                </span>
                <input
                  type="date"
                  value={stlForm.periodEnd}
                  onChange={(e) => {
                    setStlForm({ ...stlForm, periodEnd: e.target.value });
                    setStlPreview(null);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stlForm.includeAllPrior}
                  onChange={(e) => {
                    setStlForm({ ...stlForm, includeAllPrior: e.target.checked });
                    setStlPreview(null);
                  }}
                  className="w-4 h-4 accent-violet-600"
                />
                {lang === 'ar'
                  ? 'شمل جميع المعاملات السابقة غير المسوّاة حتى نهاية الفترة'
                  : 'Include all prior unsettled items up to Period End'}
              </label>

              <button
                type="button"
                onClick={handlePreviewSettlement}
                disabled={stlBusy || !stlForm.driverId}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {lang === 'ar' ? 'معاينة التسوية' : 'Preview Settlement'}
              </button>
            </div>

            {stlPreview && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">{lang === 'ar' ? 'عدد الطلبات' : 'Orders'}</div>
                    <div className="font-extrabold text-sm">
                      {stlPreview.orderCount} ({stlPreview.totalRoadKm} km)
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{lang === 'ar' ? 'حصة الكابتن + إكراميات' : 'Earnings + Tips'}</div>
                    <div className="font-extrabold text-sm text-emerald-700">
                      {stlPreview.driverEarningsEgp + stlPreview.tipsTotalEgp} EGP
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{lang === 'ar' ? 'كاش محصّل عند الكابتن' : 'Cash Collected'}</div>
                    <div className="font-extrabold text-sm text-amber-700">
                      {stlPreview.cashCollectedEgp} EGP
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{lang === 'ar' ? 'صافي التسوية' : 'Net Settlement'}</div>
                    <div className="font-extrabold text-base text-slate-900">
                      {stlPreview.netSettlementEgp > 0 ? '+' : ''}
                      {stlPreview.netSettlementEgp} EGP (
                      {stlPreview.direction === 'company_pays_driver'
                        ? lang === 'ar'
                          ? 'الشركة تدفع للكابتن'
                          : 'Company Pays Driver'
                        : stlPreview.direction === 'driver_pays_company'
                        ? lang === 'ar'
                          ? 'الكابتن يورّد للشركة'
                          : 'Driver Remits to Company'
                        : lang === 'ar'
                        ? 'متوازن'
                        : 'Balanced'}
                      )
                    </div>
                  </div>
                </div>

                {stlPreview.transactionIds.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200 text-xs">
                    <select
                      value={stlForm.method}
                      onChange={(e) =>
                        setStlForm({
                          ...stlForm,
                          method: e.target.value as SettlementPaymentMethod,
                        })
                      }
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                    >
                      <option value="instapay">InstaPay</option>
                      <option value="vodafone_cash">Vodafone Cash</option>
                      <option value="bank">{lang === 'ar' ? 'تحويل بنكي' : 'Bank Transfer'}</option>
                      <option value="cash_handover">{lang === 'ar' ? 'توريد / تسليم نقدي' : 'Cash Handover'}</option>
                    </select>
                    <input
                      type="text"
                      value={stlForm.referenceCode}
                      onChange={(e) => setStlForm({ ...stlForm, referenceCode: e.target.value })}
                      placeholder={lang === 'ar' ? 'رقم مرجع التحويل / الإيصال' : 'Reference / Receipt #'}
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                    <button
                      type="button"
                      onClick={handleConfirmSettlement}
                      disabled={stlBusy}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {lang === 'ar' ? 'اعتماد وحفظ التسوية نهائياً' : 'Confirm & Archive Settlement'}
                    </button>
                  </div>
                ) : (
                  <div className="text-xs font-bold text-amber-700">
                    {lang === 'ar'
                      ? 'لا توجد معاملات غير مسوّاة لهذا الكابتن في الفترة المختارة.'
                      : 'No unsettled transactions found for this driver in the selected period.'}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Saved Settlements Archive */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3 overflow-x-auto">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold text-sm text-slate-900">
                {lang === 'ar' ? 'أرشيف التسويات الأسبوعية والشهرية' : 'Saved Settlement Archive'}
              </h3>
              {settlements.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'carto-settlements.csv',
                      ['ID', 'Driver', 'Cycle', 'PeriodStart', 'PeriodEnd', 'Orders', 'RoadKm', 'NetEGP', 'Direction', 'Method', 'Ref', 'CreatedAt'],
                      settlements.map((s) => [
                        s.id,
                        s.driverName,
                        s.cycle,
                        s.periodStart,
                        s.periodEnd,
                        s.orderCount,
                        s.totalRoadKm,
                        s.netSettlementEgp,
                        s.direction,
                        s.method,
                        s.referenceCode,
                        s.createdAt,
                      ])
                    )
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
              )}
            </div>

            {settlements.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center">
                {lang === 'ar' ? 'لم تُجرَ تسويات بعد' : 'No settlements archived yet'}
              </div>
            ) : (
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 text-start">ID</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'الكابتن' : 'Driver'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'الدورة / الفترة' : 'Cycle / Period'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'الطلبات / كم' : 'Orders / Km'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'صافي التسوية' : 'Net Amount'}</th>
                    <th className="py-2 text-start">{lang === 'ar' ? 'الطريقة / المرجع' : 'Method / Ref'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {settlements.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 font-mono font-bold">{s.id}</td>
                      <td className="py-2.5 font-bold">{s.driverName}</td>
                      <td className="py-2.5">
                        <span className="px-2 py-0.5 rounded-lg bg-violet-100 text-violet-800 text-[10px] font-extrabold me-1">
                          {s.cycle}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {s.periodStart.slice(0, 10)} → {s.periodEnd.slice(0, 10)}
                        </span>
                      </td>
                      <td className="py-2.5">
                        {s.orderCount} • {s.totalRoadKm} km
                      </td>
                      <td className="py-2.5 font-extrabold">
                        {s.netSettlementEgp > 0 ? '+' : ''}
                        {s.netSettlementEgp} EGP
                      </td>
                      <td className="py-2.5 text-slate-600">
                        {s.method} {s.referenceCode ? `• ${s.referenceCode}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 4: IMMUTABLE TRANSACTION LEDGER */}
      {subTab === 'ledger' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={txDriverFilter}
                onChange={(e) => setTxDriverFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
              >
                <option value="all">{lang === 'ar' ? 'جميع الكباتن' : 'All Drivers'}</option>
                {driverSummaries.map((d) => (
                  <option key={d.driverId} value={d.driverId}>
                    {d.driverName}
                  </option>
                ))}
              </select>

              <select
                value={txStatusFilter}
                onChange={(e) =>
                  setTxStatusFilter(e.target.value as 'all' | 'unsettled' | 'settled')
                }
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
              >
                <option value="all">{lang === 'ar' ? 'كل الحالات' : 'All Statuses'}</option>
                <option value="unsettled">{lang === 'ar' ? 'غير مسوّاة' : 'Unsettled'}</option>
                <option value="settled">{lang === 'ar' ? 'مسوّاة' : 'Settled'}</option>
              </select>
            </div>

            {filteredTransactions.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'carto-driver-transactions.csv',
                    ['ID', 'Driver', 'OrderId', 'Type', 'AmountEGP', 'PlatformComm', 'CashCOD', 'Km', 'Status', 'SettlementId', 'Description', 'CreatedAt'],
                    filteredTransactions.map((t) => [
                      t.id,
                      t.driverName ?? t.driverId,
                      t.orderId ?? '',
                      t.type,
                      t.amountEgp,
                      t.platformCommissionEgp,
                      t.cashCollectedEgp,
                      t.distanceKm,
                      t.status,
                      t.settlementId ?? '',
                      lang === 'ar' ? t.descriptionAr : t.descriptionEn,
                      t.createdAt,
                    ])
                  )
                }
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                {lang === 'ar' ? 'تصدير CSV' : 'Export CSV'}
              </button>
            )}
          </div>

          <table className="w-full text-xs text-start">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 text-start">{lang === 'ar' ? 'الكابتن' : 'Driver'}</th>
                <th className="py-2 text-start">{lang === 'ar' ? 'النوع' : 'Type'}</th>
                <th className="py-2 text-start">{lang === 'ar' ? 'التفاصيل' : 'Description'}</th>
                <th className="py-2 text-start">{lang === 'ar' ? 'الصافي' : 'Impact'}</th>
                <th className="py-2 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.map((tx) => {
                const badge = txTypeLabel(tx.type);
                return (
                  <tr key={tx.id}>
                    <td className="py-2.5 font-bold">
                      <div>{tx.driverName ?? tx.driverId}</div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(tx.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-2.5">
                      <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${badge.cls}`}>
                        {lang === 'ar' ? badge.ar : badge.en}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-700 max-w-xs">
                      <div className="truncate">{lang === 'ar' ? tx.descriptionAr : tx.descriptionEn}</div>
                      {tx.platformCommissionEgp > 0 && (
                        <div className="text-[10px] text-violet-700">
                          {lang === 'ar' ? 'عمولة المنصة:' : 'Platform fee:'} {tx.platformCommissionEgp} EGP
                        </div>
                      )}
                    </td>
                    <td
                      className={`py-2.5 font-extrabold ${
                        tx.amountEgp >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {tx.amountEgp > 0 ? '+' : ''}
                      {tx.amountEgp} EGP
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          tx.status === 'settled'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-teal-100 text-teal-800'
                        }`}
                      >
                        {tx.status === 'settled'
                          ? `${lang === 'ar' ? 'مسوّاة' : 'Settled'}${tx.settlementId ? ` (${tx.settlementId})` : ''}`
                          : lang === 'ar'
                          ? 'مفتوحة'
                          : 'Unsettled'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
