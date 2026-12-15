import { useState } from 'react';
import {
  Bot,
  Eye,
  EyeOff,
  Languages,
  Lock,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  User,
  Zap,
} from 'lucide-react';
import type { LanguageCode } from '@carto/shared';
import { InstallAppButton } from './InstallAppButton';

interface AuthFormState {
  name: string;
  email: string;
  password: string;
  phone: string;
}

interface AuthScreenProps {
  lang: LanguageCode;
  onToggleLang: () => void;
  authMode: 'login' | 'register';
  setAuthMode: (mode: 'login' | 'register') => void;
  authForm: AuthFormState;
  setAuthForm: (next: AuthFormState) => void;
  authError: string;
  authLoading: boolean;
  onSubmit: (e: React.FormEvent) => void;
  labels: {
    tagline: string;
    loginTitle: string;
    loginSubtitle: string;
    name: string;
    phone: string;
    email: string;
    password: string;
    loginBtn: string;
    registerBtn: string;
    switchRegister: string;
    switchLogin: string;
  };
}

/**
 * Polished customer authentication screen with segmented login/register switcher.
 */
export function AuthScreen({
  lang,
  onToggleLang,
  authMode,
  setAuthMode,
  authForm,
  setAuthForm,
  authError,
  authLoading,
  onSubmit,
  labels,
}: AuthScreenProps) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="min-h-screen bg-[#0D132B] relative overflow-hidden flex items-center justify-center p-4">
      {/* Ambient 3D Gradient Orbs */}
      <div className="pointer-events-none absolute -top-36 -start-32 w-[28rem] h-[28rem] bg-violet-600/35 rounded-full blur-3xl animate-carto-drift" />
      <div className="pointer-events-none absolute -bottom-36 -end-32 w-[28rem] h-[28rem] bg-teal-500/25 rounded-full blur-3xl animate-carto-drift" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:22px_22px]" />

      <div className="relative w-full max-w-md bg-white/95 backdrop-blur-2xl rounded-[32px] shadow-[0_30px_80px_-15px_rgba(0,0,0,0.65)] p-6 sm:p-8 space-y-5 border border-white/60 animate-carto-sheet-up">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#111834] to-violet-700 p-0.5 shadow-lg shrink-0">
              <img
                src={`${import.meta.env.BASE_URL}logo.webp`}
                alt="Carto"
                className="w-full h-full rounded-[14px] bg-white p-1 object-contain"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#111834] truncate">
                {lang === 'ar' ? 'كارتو | Carto' : 'Carto'}
              </h1>
              <p className="text-xs text-violet-700 font-bold truncate">
                {labels.tagline}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleLang}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold flex items-center gap-1.5 transition active:scale-95 shrink-0"
          >
            <Languages className="w-3.5 h-3.5 text-violet-600" />
            {lang === 'ar' ? 'EN' : 'عربي'}
          </button>
        </div>

        {/* Segmented Mode Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 border border-slate-200/80">
          <button
            type="button"
            onClick={() => setAuthMode('login')}
            className={`py-2.5 rounded-xl text-xs font-extrabold transition-all ${
              authMode === 'login'
                ? 'bg-[#111834] text-white shadow-md'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {labels.loginBtn}
          </button>
          <button
            type="button"
            onClick={() => setAuthMode('register')}
            className={`py-2.5 rounded-xl text-xs font-extrabold transition-all ${
              authMode === 'register'
                ? 'bg-[#111834] text-white shadow-md'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {labels.registerBtn}
          </button>
        </div>

        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            {authMode === 'login'
              ? labels.loginTitle
              : lang === 'ar'
              ? 'إنشاء حساب عميل جديد ✨'
              : 'Create Customer Account ✨'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">{labels.loginSubtitle}</p>
        </div>

        {authError && (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold animate-carto-pop">
            {authError}
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-3">
          {authMode === 'register' && (
            <>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
                <input
                  type="text"
                  required
                  placeholder={labels.name}
                  value={authForm.name}
                  onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                  className="w-full ps-10 pe-4 py-3 rounded-2xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500 text-sm font-semibold transition"
                />
              </div>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
                <input
                  type="text"
                  required
                  placeholder={labels.phone}
                  value={authForm.phone}
                  onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })}
                  className="w-full ps-10 pe-4 py-3 rounded-2xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500 text-sm font-semibold transition"
                />
              </div>
            </>
          )}

          <div className="relative">
            <Mail className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              type="email"
              required
              placeholder={labels.email}
              value={authForm.email}
              onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
              className="w-full ps-10 pe-4 py-3 rounded-2xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500 text-sm font-semibold transition"
            />
          </div>

          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              type={showPassword ? 'text' : 'password'}
              required
              placeholder={labels.password}
              value={authForm.password}
              onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
              className="w-full ps-10 pe-11 py-3 rounded-2xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500 text-sm font-semibold transition"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute top-1/2 -translate-y-1/2 end-3 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={authLoading}
            className="carto-3d-pill w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#111834] via-violet-800 to-violet-600 hover:from-[#1E1B4B] hover:to-violet-700 text-white font-extrabold text-sm transition disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <Sparkles className="w-4 h-4 text-teal-300" />
            <span>
              {authLoading
                ? lang === 'ar'
                  ? 'جاري الدخول...'
                  : 'Signing in...'
                : authMode === 'login'
                ? labels.loginBtn
                : labels.registerBtn}
            </span>
          </button>
        </form>

        {/* Feature Trust Strip */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-2 text-center">
            <MapPin className="w-3.5 h-3.5 text-teal-600 mx-auto mb-0.5" />
            <div className="text-[10px] font-extrabold text-slate-700">
              {lang === 'ar' ? 'GPS مباشر' : 'Live GPS'}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-2 text-center">
            <Bot className="w-3.5 h-3.5 text-violet-600 mx-auto mb-0.5" />
            <div className="text-[10px] font-extrabold text-slate-700">
              {lang === 'ar' ? 'مساعد ذكي' : 'Smart AI'}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-2 text-center">
            <Zap className="w-3.5 h-3.5 text-amber-500 mx-auto mb-0.5" />
            <div className="text-[10px] font-extrabold text-slate-700">
              {lang === 'ar' ? 'إنستا باي' : 'InstaPay'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
          className="w-full text-center text-xs text-violet-700 font-extrabold hover:underline"
        >
          {authMode === 'login' ? labels.switchRegister : labels.switchLogin}
        </button>

        <div className="pt-2 border-t border-slate-100">
          <InstallAppButton lang={lang} variant="auth" />
        </div>
      </div>
    </div>
  );
}
