import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, QrCode, Smartphone } from 'lucide-react';
import type { LanguageCode, PaymentReceivingConfig } from '@carto/shared';

interface InstaPayPayCardProps {
  lang: LanguageCode;
  config: PaymentReceivingConfig | null;
  amount: number;
  orderId?: string;
}

export function InstaPayPayCard({
  lang,
  config,
  amount,
  orderId,
}: InstaPayPayCardProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handle = config?.instapayHandle?.trim() || '';
  const link = config?.instapayLink?.trim() || '';
  const receiverName = config?.instapayReceiverName?.trim() || '';

  const qrPayload = link || handle;

  useEffect(() => {
    let active = true;
    if (!qrPayload) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(qrPayload, {
      width: 220,
      margin: 1,
      color: { dark: '#111834', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => {
        setCopiedField((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (!handle && !link) {
    return (
      <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold">
        {lang === 'ar'
          ? 'لم يتم ضبط عنوان أو رابط InstaPay بعد من لوحة الإدارة.'
          : 'InstaPay handle/link is not configured yet in Admin Settings.'}
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-br from-purple-950 via-[#111834] to-violet-900 text-white rounded-2xl p-4 space-y-3 border border-violet-400/30 shadow-lg">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center">
            <Smartphone className="w-4 h-4 text-teal-300" />
          </div>
          <div>
            <div className="text-xs font-extrabold">
              {lang === 'ar' ? 'الدفع الفوري عبر InstaPay' : 'Instant Pay via InstaPay'}
            </div>
            {receiverName && (
              <div className="text-[11px] text-violet-200">
                {lang === 'ar' ? 'المستلم: ' : 'Receiver: '}
                <span className="font-bold text-white">{receiverName}</span>
              </div>
            )}
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-teal-400/20 text-teal-200 text-[11px] font-extrabold border border-teal-400/30">
          {amount} {lang === 'ar' ? 'ج.م' : 'EGP'}
        </span>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-3.5 bg-white/10 rounded-2xl p-3">
        {qrDataUrl ? (
          <div className="bg-white p-2 rounded-xl shrink-0 shadow">
            <img
              src={qrDataUrl}
              alt="InstaPay QR"
              className="w-28 h-28 object-contain"
            />
          </div>
        ) : (
          <div className="w-28 h-28 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
            <QrCode className="w-8 h-8 text-violet-300" />
          </div>
        )}

        <div className="flex-1 w-full space-y-2 text-xs">
          {handle && (
            <div className="flex items-center justify-between gap-2 bg-slate-950/60 px-3 py-2 rounded-xl border border-white/10">
              <div className="min-w-0">
                <div className="text-[10px] text-slate-400">
                  {lang === 'ar' ? 'عنوان الدفع (IPA)' : 'InstaPay Address (IPA)'}
                </div>
                <div dir="ltr" className="font-mono font-bold text-teal-300 truncate">
                  {handle}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyValue('ipa', handle)}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 font-bold text-[11px] flex items-center gap-1"
              >
                {copiedField === 'ipa' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {lang === 'ar' ? 'نسخ' : 'Copy'}
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 bg-slate-950/60 px-3 py-2 rounded-xl border border-white/10">
            <div>
              <div className="text-[10px] text-slate-400">
                {lang === 'ar' ? 'المبلغ المطلوب تحويله' : 'Exact Amount to Transfer'}
              </div>
              <div className="font-mono font-extrabold text-amber-300">
                {amount} EGP
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyValue('amt', String(amount))}
              className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 font-bold text-[11px] flex items-center gap-1"
            >
              {copiedField === 'amt' ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {lang === 'ar' ? 'نسخ' : 'Copy'}
            </button>
          </div>

          {orderId && (
            <div className="text-[11px] text-violet-200">
              {lang === 'ar'
                ? `💡 اكتب رقم الطلب (${orderId}) في ملاحظات التحويل لتسريع التأكيد التلقائي.`
                : `💡 Put Order ID (${orderId}) in transfer notes for instant auto-match.`}
            </div>
          )}
        </div>
      </div>

      {link && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-600 hover:to-emerald-600 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 shadow-md transition"
        >
          <ExternalLink className="w-4 h-4" />
          {lang === 'ar'
            ? 'فتح رابط الدفع في تطبيق InstaPay'
            : 'Open Official InstaPay Payment Link'}
        </a>
      )}
    </div>
  );
}
