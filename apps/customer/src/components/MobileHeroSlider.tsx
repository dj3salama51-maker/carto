import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Navigation,
  Sparkles,
  Tag,
  Wallet,
} from 'lucide-react';
import type { LanguageCode, PromoCode } from '@carto/shared';

interface MobileHeroSliderProps {
  lang: LanguageCode;
  userName: string;
  onlineDriversCount: number;
  walletBalance: number;
  loyaltyPoints: number;
  promos: PromoCode[];
  onOpenAI: () => void;
  onOpenWallet: () => void;
  onCopyPromo: (code: string) => void;
}

function Delivery3DSvg() {
  return (
    <svg
      viewBox="0 0 120 120"
      className="w-24 h-24 sm:w-28 sm:h-28 drop-shadow-[0_18px_24px_rgba(0,0,0,0.45)] animate-carto-float"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Glowing Base Disc */}
      <ellipse cx="60" cy="100" rx="44" ry="11" fill="#2DD4BF" fillOpacity="0.22" />
      <ellipse cx="60" cy="100" rx="30" ry="6" fill="#2DD4BF" fillOpacity="0.38" />
      {/* 3D Pin Body */}
      <path
        d="M60 14C40.1 14 24 30.1 24 50C24 72.5 52.8 94.4 58.1 98.3C59.2 99.1 60.8 99.1 61.9 98.3C67.2 94.4 96 72.5 96 50C96 30.1 79.9 14 60 14Z"
        fill="url(#pinGrad)"
        stroke="#C4B5FD"
        strokeWidth="2.5"
      />
      {/* Inner 3D White Ring */}
      <circle cx="60" cy="49" r="21" fill="#FFFFFF" fillOpacity="0.96" />
      {/* Cart Icon inside Pin */}
      <path
        d="M49 42H52.5L55.2 54.5H68.5L71 45.5H54"
        stroke="#4C1D95"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="56.5" cy="59.5" r="2.6" fill="#0D9488" />
      <circle cx="67" cy="59.5" r="2.6" fill="#0D9488" />
      {/* Orbiting sparkle */}
      <circle cx="96" cy="24" r="5" fill="#FBBF24" />
      <circle cx="24" cy="30" r="3.5" fill="#2DD4BF" />
      <defs>
        <linearGradient id="pinGrad" x1="24" y1="14" x2="96" y2="98" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8B5CF6" />
          <stop offset="0.55" stopColor="#5B21B6" />
          <stop offset="1" stopColor="#1E1B4B" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function Wallet3DSvg() {
  return (
    <svg
      viewBox="0 0 120 120"
      className="w-24 h-24 sm:w-28 sm:h-28 drop-shadow-[0_18px_24px_rgba(0,0,0,0.4)] animate-carto-float"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <ellipse cx="60" cy="100" rx="42" ry="10" fill="#10B981" fillOpacity="0.22" />
      {/* Back Floating Card */}
      <rect
        x="26"
        y="22"
        width="74"
        height="48"
        rx="12"
        transform="rotate(-8 26 22)"
        fill="url(#cardGrad)"
        stroke="#A7F3D0"
        strokeWidth="2"
      />
      {/* Front 3D Wallet Body */}
      <rect
        x="18"
        y="40"
        width="82"
        height="52"
        rx="14"
        fill="url(#walletGrad)"
        stroke="#5EEAD4"
        strokeWidth="2.5"
      />
      <rect x="68" y="56" width="34" height="20" rx="8" fill="#0F172A" stroke="#2DD4BF" strokeWidth="2" />
      <circle cx="79" cy="66" r="4" fill="#34D399" />
      <defs>
        <linearGradient id="cardGrad" x1="26" y1="22" x2="96" y2="70" gradientUnits="userSpaceOnUse">
          <stop stopColor="#34D399" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
        <linearGradient id="walletGrad" x1="18" y1="40" x2="100" y2="92" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1E293B" />
          <stop offset="1" stopColor="#0F172A" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function Promo3DSvg() {
  return (
    <svg
      viewBox="0 0 120 120"
      className="w-24 h-24 sm:w-28 sm:h-28 drop-shadow-[0_18px_24px_rgba(0,0,0,0.4)] animate-carto-float"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <ellipse cx="60" cy="100" rx="40" ry="10" fill="#F59E0B" fillOpacity="0.24" />
      <rect
        x="20"
        y="30"
        width="80"
        height="56"
        rx="16"
        transform="rotate(-6 20 30)"
        fill="url(#promoGrad)"
        stroke="#FDE68A"
        strokeWidth="2.5"
      />
      <circle cx="46" cy="51" r="6" fill="#FFFFFF" />
      <circle cx="74" cy="69" r="6" fill="#FFFFFF" />
      <line x1="72" y1="46" x2="48" y2="74" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
      <circle cx="94" cy="24" r="5" fill="#FDE047" />
      <defs>
        <linearGradient id="promoGrad" x1="20" y1="30" x2="100" y2="86" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F59E0B" />
          <stop offset="1" stopColor="#EA580C" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function MobileHeroSlider({
  lang,
  userName,
  onlineDriversCount,
  walletBalance,
  loyaltyPoints,
  promos,
  onOpenAI,
  onOpenWallet,
  onCopyPromo,
}: MobileHeroSliderProps) {
  const [activeSlide, setActiveSlide] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const firstName = userName.split(' ')[0] || userName;
  const topPromo = promos[0] ?? null;
  const totalSlides = 3;

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % totalSlides);
    }, 5200);
    return () => clearInterval(timer);
  }, []);

  const nextSlide = () => setActiveSlide((prev) => (prev + 1) % totalSlides);
  const prevSlide = () => setActiveSlide((prev) => (prev - 1 + totalSlides) % totalSlides);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const diff = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(diff) < 35) return;
    if (lang === 'ar') {
      if (diff > 0) nextSlide();
      else prevSlide();
    } else {
      if (diff < 0) nextSlide();
      else prevSlide();
    }
  };

  const slideBg =
    activeSlide === 0
      ? 'from-[#111834] via-[#27175c] to-violet-700'
      : activeSlide === 1
      ? 'from-[#0B1F2A] via-[#0F4C5C] to-emerald-700'
      : 'from-[#2A1038] via-[#6D1D5D] to-orange-600';

  return (
    <div className="carto-perspective">
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`relative overflow-hidden rounded-[28px] bg-gradient-to-br ${slideBg} text-white p-5 sm:p-7 shadow-[0_20px_45px_-14px_rgba(17,24,52,0.55)] border border-white/15 transition-all duration-500`}
      >
        {/* 3D Animated Ambient Orbs & Shimmer */}
        <div className="pointer-events-none absolute -top-12 -end-12 w-48 h-48 rounded-full bg-violet-400/25 blur-2xl animate-carto-drift" />
        <div className="pointer-events-none absolute -bottom-14 -start-10 w-44 h-44 rounded-full bg-teal-400/20 blur-2xl animate-carto-drift" />
        <div className="pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-white/10 to-transparent animate-carto-shimmer" />

        {/* Slide Content */}
        <div className="relative flex items-center justify-between gap-3 sm:gap-6 min-h-[152px] sm:min-h-[175px]">
          {activeSlide === 0 && (
            <>
              <div className="flex-1 min-w-0 space-y-2.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/15 text-[11px] font-extrabold">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span>
                    {onlineDriversCount}{' '}
                    {lang === 'ar' ? 'كابتن جاهز قريب منك' : 'riders live nearby'}
                  </span>
                </div>
                <h2 className="text-lg sm:text-3xl font-extrabold leading-snug">
                  {lang === 'ar'
                    ? `أهلاً ${firstName}! طلبك في دقايق 🚀`
                    : `Hey ${firstName}! Delivered in Minutes 🚀`}
                </h2>
                <p className="text-[11px] sm:text-sm text-violet-100/90 line-clamp-2 max-w-md">
                  {lang === 'ar'
                    ? 'نظام GPS مباشر يرشّح أقرب كابتن ومساعد ذكي يجهز طلبك بضغطة واحدة.'
                    : 'Live GPS nearest-rider dispatch + Smart AI order assistant.'}
                </p>
                <div className="pt-1 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onOpenAI}
                    className="carto-3d-pill px-4 py-2 rounded-2xl bg-gradient-to-r from-teal-400 to-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
                  >
                    <Bot className="w-4 h-4" />
                    {lang === 'ar' ? 'اطلب مع المساعد الذكي' : 'Order with AI'}
                  </button>
                </div>
              </div>
              <div className="shrink-0">
                <Delivery3DSvg />
              </div>
            </>
          )}

          {activeSlide === 1 && (
            <>
              <div className="flex-1 min-w-0 space-y-2.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-400/20 border border-emerald-300/30 text-emerald-200 text-[11px] font-extrabold">
                  <Navigation className="w-3.5 h-3.5 animate-pulse" />
                  {lang === 'ar' ? 'شحن فوري عبر InstaPay' : 'Instant InstaPay Ready'}
                </div>
                <h2 className="text-lg sm:text-3xl font-extrabold leading-snug">
                  {lang === 'ar'
                    ? `رصيد محفظتك ${walletBalance} ج.م ✨`
                    : `Wallet Balance: ${walletBalance} EGP ✨`}
                </h2>
                <p className="text-[11px] sm:text-sm text-emerald-100/90 max-w-md">
                  {lang === 'ar'
                    ? `لديك ${loyaltyPoints} نقطة ولاء — اشحن محفظتك أو ادفع طلباتك بإنستا باي بضغطة واحدة.`
                    : `You have ${loyaltyPoints} loyalty points — top up or pay directly via InstaPay.`}
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onOpenWallet}
                    className="carto-3d-pill px-4 py-2 rounded-2xl bg-white text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
                  >
                    <Wallet className="w-4 h-4 text-emerald-600" />
                    {lang === 'ar' ? 'إدارة المحفظة والولاء' : 'Open Wallet & Points'}
                  </button>
                </div>
              </div>
              <div className="shrink-0">
                <Wallet3DSvg />
              </div>
            </>
          )}

          {activeSlide === 2 && (
            <>
              <div className="flex-1 min-w-0 space-y-2.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/30 text-amber-200 text-[11px] font-extrabold">
                  <Sparkles className="w-3.5 h-3.5 animate-spin" style={{ animationDuration: '5s' }} />
                  {lang === 'ar' ? 'عروض وكوبونات كارتو' : 'Carto Special Deals'}
                </div>
                <h2 className="text-lg sm:text-3xl font-extrabold leading-snug">
                  {topPromo
                    ? lang === 'ar'
                      ? `وفر مع كود ${topPromo.code} 🎁`
                      : `Save with code ${topPromo.code} 🎁`
                    : lang === 'ar'
                    ? 'نقاط مكافآت مع كل طلب 🎁'
                    : 'Cashback Points on Every Order 🎁'}
                </h2>
                <p className="text-[11px] sm:text-sm text-amber-100/90 max-w-md">
                  {topPromo
                    ? lang === 'ar'
                      ? topPromo.descriptionAr
                      : topPromo.descriptionEn
                    : lang === 'ar'
                    ? 'اجمع نقاط الولاء تلقائياً مع كل طلب واستبدلها برصيد فوري في محفظتك.'
                    : 'Earn loyalty points automatically with every delivered order.'}
                </p>
                {topPromo && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onCopyPromo(topPromo.code)}
                      className="carto-3d-pill px-4 py-2 rounded-2xl bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
                    >
                      <Tag className="w-4 h-4" />
                      {lang === 'ar'
                        ? `نسخ كود ${topPromo.code}`
                        : `Copy ${topPromo.code}`}
                    </button>
                  </div>
                )}
              </div>
              <div className="shrink-0">
                <Promo3DSvg />
              </div>
            </>
          )}
        </div>

        {/* Carousel Controls & Glowing Indicators */}
        <div className="relative flex items-center justify-between pt-3 mt-2 border-t border-white/10">
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map((idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setActiveSlide(idx)}
                className={`h-2 rounded-full transition-all duration-300 ${
                  activeSlide === idx
                    ? 'w-7 bg-teal-300 shadow-[0_0_10px_rgba(94,234,212,0.85)]'
                    : 'w-2 bg-white/30 hover:bg-white/50'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={prevSlide}
              aria-label="Previous slide"
              className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition"
            >
              {lang === 'ar' ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={nextSlide}
              aria-label="Next slide"
              className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition"
            >
              {lang === 'ar' ? (
                <ChevronLeft className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
