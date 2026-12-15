import { useState, useRef, useEffect } from 'react';
import {
  CheckCircle2,
  Loader2,
  Plus,
  Send,
  ShoppingCart,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AIChatResponse,
  AvailableAIModelOption,
  LanguageCode,
  Product,
  Store,
} from '@carto/shared';
import { apiRequest } from '../api';

interface RobotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  provider?: AIChatResponse['provider'];
  usedKeyLabel?: string;
  suggestions?: AIChatResponse['suggestedProducts'];
  bundle?: AIChatResponse['quickCartBundle'];
}

interface FloatingAIRobotProps {
  lang: LanguageCode;
  token: string;
  lat: number;
  lng: number;
  activeAddressText?: string;
  onAddProduct: (product: Product, store: Store) => void;
  onApplyBundle: (
    bundle: NonNullable<AIChatResponse['quickCartBundle']>,
    suggestions?: AIChatResponse['suggestedProducts']
  ) => void;
}

function RobotSvgMascot({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Antenna */}
      <line
        x1="32"
        y1="6"
        x2="32"
        y2="14"
        stroke="#5EEAD4"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="32" cy="6" r="4" fill="#2DD4BF" />
      {/* Ear domes */}
      <rect x="6" y="26" width="6" height="14" rx="3" fill="#A78BFA" />
      <rect x="52" y="26" width="6" height="14" rx="3" fill="#A78BFA" />
      {/* Robot head */}
      <rect
        x="11"
        y="14"
        width="42"
        height="36"
        rx="12"
        fill="#1E1B4B"
        stroke="#C4B5FD"
        strokeWidth="2.5"
      />
      {/* Visor */}
      <rect x="17" y="22" width="30" height="15" rx="6" fill="#0F172A" />
      {/* Glowing Eyes */}
      <circle cx="25" cy="29.5" r="3.3" fill="#2DD4BF" />
      <circle cx="39" cy="29.5" r="3.3" fill="#2DD4BF" />
      <circle cx="26" cy="28.3" r="1" fill="#FFFFFF" />
      <circle cx="40" cy="28.3" r="1" fill="#FFFFFF" />
      {/* Friendly Smile */}
      <path
        d="M25 42C27.5 44.5 36.5 44.5 39 42"
        stroke="#5EEAD4"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Neck / Chest hint */}
      <rect x="22" y="51" width="20" height="6" rx="3" fill="#7C3AED" />
    </svg>
  );
}

const PROVIDER_BADGE: Record<
  AIChatResponse['provider'],
  { ar: string; en: string; cls: string }
> = {
  gemini: {
    ar: 'Gemini AI',
    en: 'Gemini AI',
    cls: 'bg-sky-500/20 text-sky-200 border-sky-400/30',
  },
  groq: {
    ar: 'Groq AI',
    en: 'Groq AI',
    cls: 'bg-orange-500/20 text-orange-200 border-orange-400/30',
  },
  openai: {
    ar: 'OpenAI',
    en: 'OpenAI',
    cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
  },
  local: {
    ar: 'Carto Smart AI',
    en: 'Carto Smart AI',
    cls: 'bg-violet-500/25 text-violet-200 border-violet-400/30',
  },
};

export function FloatingAIRobot({
  lang,
  token,
  lat,
  lng,
  activeAddressText,
  onAddProduct,
  onApplyBundle,
}: FloatingAIRobotProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});
  const [availableModels, setAvailableModels] = useState<AvailableAIModelOption[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('auto');
  const [messages, setMessages] = useState<RobotMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text:
        lang === 'ar'
          ? 'أهلاً بك! أنا مساعد كارتو الذكي 🤖. قولي تحب تطلب إيه أو ميزانيتك كام وهجهزلك طلبك فوراً من المتاجر المفتوحة والمتاح حالياً.'
          : 'Hi! I am Carto AI Robot 🤖. Tell me what you want to order or your budget, and I will build your order from open stores and available items.',
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, messages]);

  useEffect(() => {
    if (!open || !token) return;
    apiRequest<{ models: AvailableAIModelOption[] }>('/api/ai/models', {}, token)
      .then((res) => {
        if (res.models?.length) {
          setAvailableModels(res.models);
        }
      })
      .catch(() => {});
  }, [open, token]);

  const sendPrompt = async (customText?: string) => {
    const query = (customText ?? input).trim();
    if (!query || sending) return;
    if (!customText) setInput('');

    const userMsg: RobotMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: query,
    };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    try {
      const res = await apiRequest<AIChatResponse>(
        '/api/ai/chat',
        {
          method: 'POST',
          body: JSON.stringify({
            message: query,
            lat,
            lng,
            lang,
            preferredKeyId: selectedModelId,
          }),
        },
        token
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          provider: res.provider,
          usedKeyLabel: res.usedKeyLabel,
          suggestions: res.suggestedProducts,
          bundle: res.quickCartBundle,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : lang === 'ar'
              ? 'تعذر التواصل مع المساعد الذكي الآن'
              : 'Could not reach AI assistant right now',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const quickPrompts =
    lang === 'ar'
      ? ['عاوز وجبة سريعة تحت 250 جنيه', 'رشحلي مشروبات وسناكس متاحة', 'عاوز طلب صيدلية سريع']
      : ['Fast meal under 250 EGP', 'Available snacks & drinks', 'Quick pharmacy essentials'];

  return (
    <>
      {/* Floating Robot Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={lang === 'ar' ? 'مساعد كارتو الذكي' : 'Carto AI Robot'}
        className="fixed bottom-20 md:bottom-6 end-5 z-40 group flex items-center gap-2.5 bg-gradient-to-br from-[#111834] via-violet-900 to-violet-700 text-white p-3.5 rounded-full shadow-2xl shadow-violet-900/40 border-2 border-teal-400/50 hover:scale-105 active:scale-95 transition-all duration-200"
      >
        <span className="absolute -top-1 -end-1 flex h-3.5 w-3.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-teal-400 border border-[#111834]" />
        </span>
        <RobotSvgMascot className="w-8 h-8 transition-transform group-hover:rotate-6" />
        <span className="hidden sm:inline text-xs font-extrabold pe-1">
          {lang === 'ar' ? 'مساعد الطلبات 🤖' : 'AI Order Bot'}
        </span>
      </button>

      {/* Floating Robot Chat Window */}
      {open && (
        <div
          className="fixed bottom-36 md:bottom-24 end-4 sm:end-5 z-50 w-[calc(100vw-2rem)] sm:w-[400px] max-h-[75vh] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-[#111834] via-violet-900 to-violet-700 text-white px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
                <RobotSvgMascot className="w-8 h-8" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                  {lang === 'ar' ? 'مساعد كارتو الذكي' : 'Carto Order Robot'}
                  <Sparkles className="w-3.5 h-3.5 text-teal-300" />
                </h3>
                <p className="text-[11px] text-slate-300 truncate max-w-[220px]">
                  {activeAddressText
                    ? activeAddressText
                    : lang === 'ar'
                    ? 'يحدد طلبك حسب المتاح والمفتوح حولك'
                    : 'Builds orders from open stores nearby'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-xl hover:bg-white/15 transition"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Available AI Model Selector */}
          <div className="px-3.5 py-2 bg-slate-900 text-white border-b border-slate-800 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-300 font-bold shrink-0">
              {lang === 'ar' ? 'الموديل:' : 'Model:'}
            </span>
            <select
              value={selectedModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-teal-200 font-bold focus:outline-none focus:ring-1 focus:ring-teal-400"
            >
              {availableModels.length === 0 ? (
                <option value="auto">
                  {lang === 'ar' ? '🤖 تلقائي (أفضل متاح)' : '🤖 Auto (Best Available)'}
                </option>
              ) : (
                availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.provider === 'auto'
                      ? lang === 'ar'
                        ? '⚡ تلقائي (توزيع ذكي بين المفاتيح)'
                        : '⚡ Auto Smart Load Balancer'
                      : m.provider === 'local'
                      ? lang === 'ar'
                        ? '🧠 محرك كارتو المحلي (سريع ومجاني)'
                        : '🧠 Carto Local Smart AI'
                      : `${m.provider.toUpperCase()} • ${m.model} (${m.label})${
                          m.inCooldown ? ' [Cooldown]' : ''
                        }`}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Messages */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                    msg.role === 'user'
                      ? 'bg-[#111834] text-white rounded-be-sm'
                      : 'bg-white text-slate-800 border border-slate-200 rounded-bs-sm'
                  }`}
                >
                  {msg.role === 'assistant' && msg.provider && (
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border bg-slate-900 ${
                          PROVIDER_BADGE[msg.provider].cls
                        }`}
                      >
                        {lang === 'ar'
                          ? PROVIDER_BADGE[msg.provider].ar
                          : PROVIDER_BADGE[msg.provider].en}
                      </span>
                      {msg.usedKeyLabel && (
                        <span className="text-[10px] text-slate-400">
                          ({msg.usedKeyLabel})
                        </span>
                      )}
                    </div>
                  )}

                  <p className="whitespace-pre-line">{msg.text}</p>

                  {/* 1-Click Complete Order Bundle */}
                  {msg.bundle && msg.bundle.items.length > 0 && (
                    <div className="mt-2.5 p-2.5 rounded-xl bg-violet-50 border border-violet-200 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-extrabold text-violet-950">
                        <span>
                          {lang === 'ar'
                            ? msg.bundle.storeNameAr || 'طلب مقترح جاهز'
                            : msg.bundle.storeNameEn || 'Suggested Order Bundle'}
                        </span>
                        <span className="text-teal-700">
                          {msg.bundle.bundleTotal}{' '}
                          {lang === 'ar' ? 'ج.م' : 'EGP'}
                        </span>
                      </div>
                      <ul className="space-y-1 text-[11px] text-slate-700">
                        {msg.bundle.items.map((bi) => (
                          <li
                            key={bi.productId}
                            className="flex items-center justify-between"
                          >
                            <span>
                              {bi.imageEmoji}{' '}
                              {lang === 'ar' ? bi.nameAr : bi.nameEn} ×{' '}
                              {bi.quantity}
                            </span>
                            <span className="font-semibold">
                              {bi.price * bi.quantity}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => onApplyBundle(msg.bundle!, msg.suggestions)}
                        className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-[#111834] to-violet-700 hover:from-violet-800 hover:to-violet-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition shadow-sm"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        {lang === 'ar'
                          ? 'تجهيز الطلب وإضافته للسلة'
                          : 'Add Complete Order to Cart'}
                      </button>
                    </div>
                  )}

                  {/* Individual Suggested Products */}
                  {msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="mt-2.5 space-y-1.5">
                      {msg.suggestions.slice(0, 4).map((rec) => {
                        const isAdded = addedIds[rec.product.id];
                        return (
                          <div
                            key={rec.product.id}
                            className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-slate-900 truncate">
                                {rec.product.imageEmoji}{' '}
                                {lang === 'ar'
                                  ? rec.product.nameAr
                                  : rec.product.nameEn}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate">
                                {lang === 'ar'
                                  ? rec.store.nameAr
                                  : rec.store.nameEn}{' '}
                                • {rec.product.price}{' '}
                                {lang === 'ar' ? 'ج.م' : 'EGP'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onAddProduct(rec.product, rec.store);
                                setAddedIds((prev) => ({
                                  ...prev,
                                  [rec.product.id]: true,
                                }));
                              }}
                              className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition ${
                                isAdded
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-teal-600 hover:bg-teal-700 text-white'
                              }`}
                            >
                              {isAdded ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  {lang === 'ar' ? 'أُضيف' : 'Added'}
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3 h-3" />
                                  {lang === 'ar' ? 'أضف' : 'Add'}
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {sending && (
              <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
                <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
                <span>
                  {lang === 'ar'
                    ? 'جاري فحص المتاجر المفتوحة والأصناف المتاحة...'
                    : 'Checking open stores and available items...'}
                </span>
              </div>
            )}
          </div>

          {/* Quick Prompt Chips */}
          <div className="px-3 pt-2 pb-1 bg-white border-t border-slate-100 flex gap-1.5 overflow-x-auto">
            {quickPrompts.map((qp) => (
              <button
                key={qp}
                type="button"
                disabled={sending}
                onClick={() => sendPrompt(qp)}
                className="shrink-0 text-[11px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-violet-50 hover:text-violet-700 text-slate-700 font-semibold transition border border-slate-200"
              >
                {qp}
              </button>
            ))}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt();
            }}
            className="p-3 bg-white border-t border-slate-100 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'اكتب طلبك هنا (مثلاً: وجبة غداء + عصير)...'
                  : 'Ask AI to build your order...'
              }
              className="flex-1 px-3 py-2 rounded-xl bg-slate-100 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="p-2.5 rounded-xl bg-gradient-to-r from-[#111834] to-violet-700 text-white disabled:opacity-50 hover:opacity-95 transition"
              aria-label="Send"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
