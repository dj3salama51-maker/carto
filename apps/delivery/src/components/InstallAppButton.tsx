import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import type { LanguageCode } from '@carto/shared';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __cartoInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

function getDeferredPrompt(): BeforeInstallPromptEvent | null {
  if (typeof window === 'undefined') return null;
  return window.__cartoInstallPrompt ?? null;
}

function clearDeferredPrompt() {
  if (typeof window !== 'undefined') {
    window.__cartoInstallPrompt = null;
  }
}

function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  return /whatsapp|fban|fbav|instagram|telegram|line\/|snapchat|\bwv\b/.test(ua);
}

const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__cartoInstallPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });
  window.addEventListener('carto:install-ready', () => notifyListeners());
  window.addEventListener('carto:app-installed', () => {
    clearDeferredPrompt();
    notifyListeners();
  });
  window.addEventListener('appinstalled', () => {
    clearDeferredPrompt();
    notifyListeners();
  });
}

const APK_URL = '/api/download/android/delivery';
const APK_FILENAME = 'carto-delivery.apk';

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return (
    Boolean(cap?.isNativePlatform?.()) ||
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

function detectPlatform(): 'ios' | 'android' | 'desktop' {
  if (typeof navigator === 'undefined') return 'android';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

interface InstallAppButtonProps {
  lang: LanguageCode;
  variant?: 'header' | 'auth';
}

export function InstallAppButton({
  lang,
  variant = 'header',
}: InstallAppButtonProps) {
  const [hasPrompt, setHasPrompt] = useState<boolean>(() => Boolean(getDeferredPrompt()));
  const [installed, setInstalled] = useState<boolean>(() => isRunningStandalone());
  const [inApp] = useState<boolean>(() => isInAppBrowser());
  const [apkStarted, setApkStarted] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [platform] = useState<'ios' | 'android' | 'desktop'>(() => detectPlatform());
  const [guideOs, setGuideOs] = useState<'android' | 'ios' | 'desktop'>(() =>
    detectPlatform()
  );

  useEffect(() => {
    const sync = () => {
      setHasPrompt(Boolean(getDeferredPrompt()));
      setInstalled(isRunningStandalone());
    };
    sync();
    listeners.add(sync);
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = () => sync();
    mq.addEventListener?.('change', onChange);
    return () => {
      listeners.delete(sync);
      mq.removeEventListener?.('change', onChange);
    };
  }, []);

  if (installed) {
    if (variant === 'header') return null;
    return (
      <div className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-extrabold flex items-center justify-center gap-2">
        <CheckCircle2 className="w-4 h-4" />
        <span>
          {lang === 'ar' ? 'تطبيق الكابتن مثبّت على جهازك ✓' : 'Driver App Installed ✓'}
        </span>
      </div>
    );
  }

  const triggerApkDownload = () => {
    const a = document.createElement('a');
    a.href = APK_URL;
    a.download = APK_FILENAME;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setApkStarted(true);
  };

  const handlePwaPrompt = async () => {
    const deferred = getDeferredPrompt();
    if (!deferred) return false;
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      clearDeferredPrompt();
      notifyListeners();
      if (choice.outcome === 'accepted') {
        setInstalled(true);
        return true;
      }
    } catch {
      // Fallback to modal
    }
    return false;
  };

  const handleInstallClick = async () => {
    if (platform === 'android') {
      triggerApkDownload();
      setGuideOs('android');
      setModalOpen(true);
      return;
    }
    const accepted = await handlePwaPrompt();
    if (!accepted) {
      setModalOpen(true);
    }
  };

  const handleCopyUrl = async () => {
    const url = window.location.origin + import.meta.env.BASE_URL;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const appUrl =
    typeof window !== 'undefined'
      ? window.location.origin + import.meta.env.BASE_URL
      : '/delivery/';

  return (
    <>
      {variant === 'auth' ? (
        <button
          type="button"
          onClick={handleInstallClick}
          className="w-full py-3 px-4 rounded-xl bg-violet-600/25 hover:bg-violet-600/35 text-violet-200 border border-violet-400/40 font-extrabold text-xs sm:text-sm transition flex items-center justify-center gap-2"
        >
          <Smartphone className="w-4 h-4" />
          <span>
            {platform === 'android'
              ? lang === 'ar'
                ? 'تحميل تطبيق الكابتن للأندرويد (APK مباشر)'
                : 'Download Driver Android APK'
              : lang === 'ar'
              ? 'تنزيل تطبيق الكابتن للموبايل (Android / iPhone)'
              : 'Download Driver Mobile App'}
          </span>
          <Download className="w-4 h-4" />
        </button>
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          title={
            lang === 'ar'
              ? 'تنزيل تطبيق الكابتن للموبايل'
              : 'Install Driver App'
          }
          className="px-2.5 sm:px-3 py-2 rounded-xl bg-violet-600/25 hover:bg-violet-600/35 text-violet-200 border border-violet-400/40 text-[11px] sm:text-xs font-extrabold flex items-center gap-1.5 transition shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>
            {lang === 'ar' ? 'تنزيل التطبيق' : 'Get App'}
          </span>
        </button>
      )}

      {modalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[1200] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
          >
            <div className="bg-slate-900 text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-700 space-y-5 relative">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 absolute top-4 end-4"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3.5 pe-8">
                <img
                  src={`${import.meta.env.BASE_URL}icon-192.png`}
                  alt="Carto Driver"
                  className="w-14 h-14 rounded-2xl shadow-md border border-slate-700 shrink-0"
                />
                <div>
                  <h3 className="text-lg font-extrabold text-white">
                    {lang === 'ar' ? 'تنزيل تطبيق كابتن كارتو' : 'Install Carto Driver App'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {lang === 'ar'
                      ? 'تطبيق مستقل للكابتن لتتبع GPS المباشر واستقبال الطلبات'
                      : 'Standalone rider app with live GPS tracking & instant offers'}
                  </p>
                </div>
              </div>

              {inApp && (
                <div className="rounded-2xl bg-amber-500/15 border border-amber-400/50 p-3 space-y-2 text-xs text-amber-200">
                  <div className="font-extrabold">
                    {lang === 'ar'
                      ? '⚠️ أنت تفتح الرابط من داخل متصفح تطبيق (واتساب/فيسبوك) — لا يدعم التثبيت مباشرة.'
                      : '⚠️ In-app browser detected (WhatsApp/Facebook). Open in Chrome/Safari to install.'}
                  </div>
                  {guideOs === 'android' && (
                    <a
                      href={`intent://${window.location.host}${import.meta.env.BASE_URL}#Intent;scheme=https;package=com.android.chrome;end`}
                      className="w-full py-2 px-3 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'فتح في Chrome للتثبيت المباشر' : 'Open in Chrome to Install'}
                    </a>
                  )}
                </div>
              )}

              {apkStarted && (
                <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-3 text-xs text-emerald-200 font-bold flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    {lang === 'ar'
                      ? 'بدأ تنزيل ملف تطبيق الكابتن (carto-delivery.apk) مباشرة على هاتفك! بعد انتهاء التحميل اضغط عليه لبدء التثبيت.'
                      : 'Direct APK download started (carto-delivery.apk)! Tap the file when done to install.'}
                  </span>
                </div>
              )}

              <a
                href={APK_URL}
                download={APK_FILENAME}
                onClick={() => setApkStarted(true)}
                className="w-full py-3.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg transition"
              >
                <Download className="w-4 h-4" />
                {lang === 'ar'
                  ? 'تنزيل تطبيق الكابتن للأندرويد (APK)'
                  : 'Download Driver APK Directly'}
              </a>

              {hasPrompt && (
                <button
                  type="button"
                  onClick={handlePwaPrompt}
                  className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 font-extrabold text-xs flex items-center justify-center gap-2"
                >
                  <Smartphone className="w-4 h-4" />
                  {lang === 'ar'
                    ? 'أو تثبيت سريع عبر المتصفح (بدون ملف APK)'
                    : 'Or quick-install via browser (PWA)'}
                </button>
              )}

              <div className="grid grid-cols-3 gap-1.5 bg-slate-800 p-1 rounded-xl text-xs font-bold">
                {(
                  [
                    { id: 'android', label: 'Android' },
                    { id: 'ios', label: 'iPhone / iPad' },
                    { id: 'desktop', label: lang === 'ar' ? 'كمبيوتر' : 'Desktop' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setGuideOs(item.id)}
                    className={`py-2 rounded-lg transition ${
                      guideOs === item.id
                        ? 'bg-emerald-500 text-slate-950 shadow-sm'
                        : 'text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {guideOs === 'android' && (
                <ol className="space-y-2.5 text-xs text-slate-200 bg-slate-800/70 p-4 rounded-2xl border border-slate-700">
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-extrabold shrink-0">
                      1
                    </span>
                    <span>
                      {lang === 'ar'
                        ? 'اضغط زر "تنزيل تطبيق الكابتن للأندرويد (APK)" بالأعلى وسيبدأ التحميل مباشرة.'
                        : 'Tap "Download Driver APK Directly" above to start downloading immediately.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-extrabold shrink-0">
                      2
                    </span>
                    <span>
                      {lang === 'ar'
                        ? 'افتح ملف carto-delivery.apk بعد اكتمال التحميل من الإشعارات أو مدير الملفات.'
                        : 'Open carto-delivery.apk from notifications or your Downloads folder.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-extrabold shrink-0">
                      3
                    </span>
                    <span>
                      {lang === 'ar'
                        ? 'اضغط "تثبيت" (Install) — وإذا ظهرت رسالة Play Protect اضغط "تثبيت على أي حال".'
                        : 'Tap "Install" (allow unknown apps / Play Protect prompt if shown).'}
                    </span>
                  </li>
                </ol>
              )}

              {guideOs === 'ios' && (
                <ol className="space-y-2.5 text-xs text-slate-200 bg-slate-800/70 p-4 rounded-2xl border border-slate-700">
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-extrabold shrink-0">
                      1
                    </span>
                    <span>
                      {lang === 'ar'
                        ? 'افتح رابط الكابتن في متصفح Safari على الآيفون.'
                        : 'Open the Driver URL in Safari on your iPhone.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-extrabold shrink-0">
                      2
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      {lang === 'ar' ? 'اضغط زر المشاركة' : 'Tap the Share button'}
                      <Share className="w-4 h-4 text-sky-400 inline" />
                      {lang === 'ar' ? 'أسفل الشاشة.' : 'at the bottom.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-extrabold shrink-0">
                      3
                    </span>
                    <span>
                      {lang === 'ar'
                        ? 'اختر "إضافة إلى الصفحة الرئيسية" (Add to Home Screen) ثم "إضافة".'
                        : 'Select "Add to Home Screen" then tap "Add".'}
                    </span>
                  </li>
                </ol>
              )}

              {guideOs === 'desktop' && (
                <div className="space-y-2 text-xs text-slate-300 bg-slate-800/70 p-4 rounded-2xl border border-slate-700">
                  <p>
                    {lang === 'ar'
                      ? 'لتثبيت نسخة الدليفري على موبايل الكابتن: انسخ الرابط بالأسفل وافتحه على هاتف الكابتن ثم اضغط تثبيت، أو اضغط أيقونة التثبيت في شريط العنوان.'
                      : 'Copy the link below to open on the rider’s phone browser and install it, or click the Install icon in Chrome / Edge address bar.'}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-[11px] font-bold text-slate-400">
                  {lang === 'ar' ? 'رابط نسخة الدليفري المباشر:' : 'Direct Driver App Link:'}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={appUrl}
                    dir="ltr"
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs font-mono text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        {lang === 'ar' ? 'تم النسخ' : 'Copied'}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        {lang === 'ar' ? 'نسخ الرابط' : 'Copy'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
