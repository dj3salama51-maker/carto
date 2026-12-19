import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarCheck,
  Route,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  DriverAccountSummary,
  DriverLedgerTransaction,
  DriverPayout,
  DriverProfile,
  DriverSettlement,
  LanguageCode,
} from '@carto/shared';

interface EarningsDashboardProps {
  lang: LanguageCode;
  driver: DriverProfile;
  summary: DriverAccountSummary | null;
  transactions: DriverLedgerTransaction[];
  settlements: DriverSettlement[];
  payouts: DriverPayout[];
  availableForPayout: number;
  onOpenPayoutModal: () => void;
}

const TX_BADGE_MAP: Record<
  DriverLedgerTransaction['type'],
  { ar: string; en: string; cls: string }
> = {
  delivery_earning: {
    ar: 'أرباح توصيل',
    en: 'Delivery',
    cls: 'bg-emerald-100 text-emerald-800',
  },
  tip_earning: {
    ar: 'إكرامية 100%',
    en: 'Tip 100%',
    cls: 'bg-violet-100 text-violet-800',
  },
  cash_collected: {
    ar: 'كاش محصّل',
    en: 'Cash COD',
    cls: 'bg-amber-100 text-amber-800',
  },
  bonus: { ar: 'مكافأة', en: 'Bonus', cls: 'bg-teal-100 text-teal-800' },
  deduction: { ar: 'خصم', en: 'Deduction', cls: 'bg-rose-100 text-rose-800' },
  settlement_payout: {
    ar: 'تسوية',
    en: 'Settlement',
    cls: 'bg-slate-900 text-white',
  },
};

/**
 * Full-featured Captain earnings, COD balance, ledger history, and settlement view.
 */
export function EarningsDashboard({
  lang,
  driver,
  summary,
  transactions,
  settlements,
  payouts,
  availableForPayout,
  onOpenPayoutModal,
}: EarningsDashboardProps) {
  const netBalance = summary?.netBalanceEgp ?? 0;
  const isOwedToDriver = netBalance >= 0;
  const unsettledEarnings =
    Math.round(
      ((summary?.unsettledEarningsEgp ?? 0) +
        (summary?.unsettledTipsEgp ?? 0) +
        (summary?.unsettledAdjustmentsEgp ?? 0)) *
        100
    ) / 100;

  return (
    <div className="space-y-4 animate-carto-up">
      {/* Hero Net Settlement Card */}
      <div
        className={`relative overflow-hidden rounded-[28px] p-5 text-white shadow-xl border border-white/15 ${
          isOwedToDriver
            ? 'bg-gradient-to-br from-[#0D132B] via-[#1E1B4B] to-emerald-800'
            : 'bg-gradient-to-br from-[#0D132B] via-slate-900 to-amber-800'
        }`}
      >
        <div className="pointer-events-none absolute -top-10 -end-10 w-40 h-40 rounded-full bg-emerald-400/20 blur-2xl" />
        <div className="relative space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-emerald-300" />
                {lang === 'ar'
                  ? 'صافي حساب التسوية الحالي'
                  : 'Current Net Settlement Balance'}
              </div>
              <div className="text-3xl font-extrabold mt-1 tracking-tight">
                {netBalance > 0 ? '+' : ''}
                {netBalance}{' '}
                <span className="text-sm font-bold text-slate-200">
                  {lang === 'ar' ? 'ج.م' : 'EGP'}
                </span>
              </div>
              <div className="text-[11px] font-semibold mt-1 text-emerald-200">
                {netBalance > 0.01
                  ? lang === 'ar'
                    ? 'مستحق لك عند شركة كارتو (يُحوّل في التسوية)'
                    : 'Payable to you by Carto'
                  : netBalance < -0.01
                  ? lang === 'ar'
                    ? 'صافي كاش محصّل مستحق توريده للشركة'
                    : 'Net COD cash to remit to Carto'
                  : lang === 'ar'
                  ? 'حسابك متوازن ومسوى بالكامل'
                  : 'Your account is settled & balanced'}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenPayoutModal}
              className="px-4 py-2.5 rounded-2xl bg-white text-slate-950 font-extrabold text-xs shadow-lg hover:bg-emerald-50 active:scale-95 transition shrink-0"
            >
              {lang === 'ar' ? 'طلب سحب' : 'Cashout'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/15 text-xs">
            <div className="rounded-2xl bg-white/10 p-2.5">
              <div className="text-[10px] text-slate-300">
                {lang === 'ar' ? 'أرباح مفتوحة' : 'Open Earnings'}
              </div>
              <div className="font-extrabold text-emerald-300 mt-0.5">
                {unsettledEarnings} {lang === 'ar' ? 'ج.م' : 'EGP'}
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 p-2.5">
              <div className="text-[10px] text-slate-300">
                {lang === 'ar' ? 'كاش محصّل' : 'Cash COD'}
              </div>
              <div className="font-extrabold text-amber-300 mt-0.5">
                {summary?.unsettledCashCollectedEgp ?? 0} {lang === 'ar' ? 'ج.م' : 'EGP'}
              </div>
            </div>
            <div className="rounded-2xl bg-white/10 p-2.5">
              <div className="text-[10px] text-slate-300">
                {lang === 'ar' ? 'متاح للسحب' : 'Withdrawable'}
              </div>
              <div className="font-extrabold text-white mt-0.5">
                {availableForPayout} {lang === 'ar' ? 'ج.م' : 'EGP'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Lifetime Stats */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm text-center">
          <TrendingUp className="w-4 h-4 text-emerald-600 mx-auto mb-1" />
          <div className="text-sm sm:text-base font-extrabold text-slate-900">
            {summary?.lifetimeEarningsEgp ?? driver.totalEarnings}
          </div>
          <div className="text-[10px] font-bold text-slate-500">
            {lang === 'ar' ? 'إجمالي الأرباح (ج.م)' : 'Lifetime (EGP)'}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm text-center">
          <CalendarCheck className="w-4 h-4 text-violet-600 mx-auto mb-1" />
          <div className="text-sm sm:text-base font-extrabold text-slate-900">
            {driver.completedTrips}
          </div>
          <div className="text-[10px] font-bold text-slate-500">
            {lang === 'ar' ? 'رحلات مكتملة' : 'Delivered Trips'}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm text-center">
          <Route className="w-4 h-4 text-teal-600 mx-auto mb-1" />
          <div className="text-sm sm:text-base font-extrabold text-slate-900">
            {summary?.totalRoadKm ?? 0} km
          </div>
          <div className="text-[10px] font-bold text-slate-500">
            {lang === 'ar' ? 'مسافات الطرق' : 'Road Distance'}
          </div>
        </div>
      </div>

      {/* Weekly / Monthly Settlements */}
      {settlements.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-2.5">
          <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
            <CalendarCheck className="w-4 h-4 text-violet-600" />
            {lang === 'ar'
              ? 'التسويات الأسبوعية والشهرية'
              : 'Weekly & Monthly Settlements'}
          </h3>
          <div className="space-y-2">
            {settlements.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-violet-50/70 border border-violet-100 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-extrabold text-violet-950 truncate">
                    {s.id} • {s.cycle === 'weekly' ? (lang === 'ar' ? 'أسبوعية' : 'Weekly') : s.cycle === 'monthly' ? (lang === 'ar' ? 'شهرية' : 'Monthly') : s.cycle}
                  </div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    {s.periodStart.slice(0, 10)} → {s.periodEnd.slice(0, 10)} •{' '}
                    {s.orderCount} {lang === 'ar' ? 'طلبات' : 'orders'} • {s.totalRoadKm} km
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <div className="font-extrabold text-slate-900">
                    {s.netSettlementEgp > 0 ? '+' : ''}
                    {s.netSettlementEgp} EGP
                  </div>
                  <div className="text-[10px] text-violet-700 font-bold">
                    {s.method}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Trip-by-Trip Ledger */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold text-sm text-slate-900">
            {lang === 'ar' ? 'سجل المعاملات المالية' : 'Financial Ledger'}
          </h3>
          <span className="text-[11px] font-bold text-slate-400">
            {transactions.length} {lang === 'ar' ? 'حركة' : 'entries'}
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-400">
            {lang === 'ar'
              ? 'ستظهر هنا كل أرباح رحلاتك والإكراميات وتحصيلات الكاش تلقائياً'
              : 'Your trip earnings, tips & cash collections will appear here'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {transactions.slice(0, 40).map((tx) => {
              const badge = TX_BADGE_MAP[tx.type];
              const positive = tx.amountEgp >= 0;
              return (
                <div
                  key={tx.id}
                  className="py-2.5 flex items-center justify-between gap-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        positive
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {positive ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${badge.cls}`}>
                          {lang === 'ar' ? badge.ar : badge.en}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(tx.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold text-slate-700 truncate mt-0.5">
                        {lang === 'ar' ? tx.descriptionAr : tx.descriptionEn}
                      </div>
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <div
                      className={`font-extrabold ${
                        positive ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {tx.amountEgp > 0 ? '+' : ''}
                      {tx.amountEgp} EGP
                    </div>
                    <div className="text-[9px] font-bold text-slate-400">
                      {tx.status === 'settled'
                        ? lang === 'ar'
                          ? 'مسوّاة'
                          : 'Settled'
                        : lang === 'ar'
                        ? 'مفتوحة'
                        : 'Open'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Payout Requests Summary */}
      {payouts.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-2">
          <div className="text-xs font-extrabold text-slate-800">
            {lang === 'ar' ? 'طلبات السحب الأخيرة' : 'Recent Cashout Requests'}
          </div>
          <div className="space-y-1.5">
            {payouts.slice(0, 5).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
              >
                <div>
                  <span className="font-extrabold">{p.amount} EGP</span>
                  <span className="text-slate-400 ms-1.5">• {p.method}</span>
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
        </div>
      )}
    </div>
  );
}
