import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Compass,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import type {
  AddressDetails,
  GeocodeResult,
  LanguageCode,
  SavedAddress,
} from '@carto/shared';
import { apiRequest } from '../api';
import { CartoMap } from './CartoMap';

export interface ActiveDeliveryLocation extends AddressDetails {
  lat: number;
  lng: number;
  address: string;
  label?: string;
}

interface AddressPickerModalProps {
  open: boolean;
  lang: LanguageCode;
  token: string;
  current: ActiveDeliveryLocation;
  savedAddresses: SavedAddress[];
  onClose: () => void;
  onConfirm: (next: ActiveDeliveryLocation) => void;
  onAddressSaved: (saved: SavedAddress) => void;
  onRelocateDemo: (lat: number, lng: number) => Promise<void>;
}

export function AddressPickerModal({
  open,
  lang,
  token,
  current,
  savedAddresses,
  onClose,
  onConfirm,
  onAddressSaved,
  onRelocateDemo,
}: AddressPickerModalProps) {
  const [draft, setDraft] = useState<ActiveDeliveryLocation>(current);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [reversing, setReversing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [relocating, setRelocating] = useState(false);
  const [labelChoice, setLabelChoice] = useState(current.label || (lang === 'ar' ? 'المنزل' : 'Home'));

  useEffect(() => {
    if (open) {
      setDraft(current);
      setLabelChoice(current.label || (lang === 'ar' ? 'المنزل' : 'Home'));
      setSearchResults([]);
      setSearchTerm('');
    }
  }, [open, current, lang]);

  // Debounced live address search
  useEffect(() => {
    if (!open) return;
    const trimmed = searchTerm.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await apiRequest<{ results: GeocodeResult[] }>(
          `/api/geo/search?q=${encodeURIComponent(trimmed)}&lang=${lang}&lat=${draft.lat}&lng=${draft.lng}`,
          {},
          token
        );
        setSearchResults(res.results);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchTerm, lang, open, token, draft.lat, draft.lng]);

  const reverseLookup = useCallback(
    async (lat: number, lng: number) => {
      setReversing(true);
      try {
        const res = await apiRequest<{ result: GeocodeResult }>(
          `/api/geo/reverse?lat=${lat}&lng=${lng}&lang=${lang}`,
          {},
          token
        );
        setDraft((prev) => ({
          ...prev,
          lat,
          lng,
          address: res.result.shortName || res.result.displayName,
        }));
      } catch {
        setDraft((prev) => ({
          ...prev,
          lat,
          lng,
          address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        }));
      } finally {
        setReversing(false);
      }
    },
    [lang, token]
  );

  const handleSelectSearchResult = (item: GeocodeResult) => {
    setDraft((prev) => ({
      ...prev,
      lat: item.lat,
      lng: item.lng,
      address: item.shortName || item.displayName,
    }));
    setSearchResults([]);
    setSearchTerm(item.shortName);
  };

  const handleDetectRealGps = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      reverseLookup(lat, lng);
    });
  };

  const handleSaveToAddresses = async () => {
    setSaving(true);
    try {
      const res = await apiRequest<{ address: SavedAddress }>(
        '/api/addresses',
        {
          method: 'POST',
          body: JSON.stringify({
            label: labelChoice,
            addressText: draft.address,
            lat: draft.lat,
            lng: draft.lng,
            building: draft.building ?? '',
            floor: draft.floor ?? '',
            apartment: draft.apartment ?? '',
            landmark: draft.landmark ?? '',
            isDefault: true,
          }),
        },
        token
      );
      onAddressSaved(res.address);
    } finally {
      setSaving(false);
    }
  };

  const handleRelocate = async () => {
    setRelocating(true);
    try {
      await onRelocateDemo(draft.lat, draft.lng);
    } finally {
      setRelocating(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-2xl rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-extrabold text-lg text-slate-900 flex items-center gap-2">
              <MapPin className="w-5 h-5 text-teal-600" />
              {lang === 'ar'
                ? 'تحديد عنوان التوصيل بدقة على الخريطة'
                : 'Pinpoint Your Delivery Address'}
            </h3>
            <p className="text-xs text-slate-500">
              {lang === 'ar'
                ? 'ابحث عن الشارع أو المنطقة، أو حرّك الخريطة تحت الدبوس، ثم أضف رقم العمارة والدور'
                : 'Search street or area, drag the map pin, and enter building/floor details'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Address Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={
              lang === 'ar'
                ? 'اكتب اسم الشارع أو الحي أو المعلم (مثال: الزمالك، المعادي، شارع التسعين)...'
                : 'Search street, neighborhood, or landmark...'
            }
            className="w-full ps-10 pe-10 py-3 rounded-2xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 text-sm"
          />
          {searching && (
            <Loader2 className="w-4 h-4 text-teal-600 animate-spin absolute top-3.5 end-3.5" />
          )}

          {searchResults.length > 0 && (
            <div className="absolute z-[500] inset-x-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
              {searchResults.map((item, idx) => (
                <button
                  key={`${item.lat}-${item.lng}-${idx}`}
                  type="button"
                  onClick={() => handleSelectSearchResult(item)}
                  className="w-full text-start px-4 py-2.5 hover:bg-teal-50 transition flex items-start gap-2.5"
                >
                  <MapPin className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 truncate">
                      {item.shortName}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {item.displayName}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleDetectRealGps}
            className="py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Compass className="w-4 h-4" />
            {lang === 'ar' ? 'تحديد موقعي الحالي (GPS)' : 'Use My Real GPS'}
          </button>
          <button
            type="button"
            onClick={handleRelocate}
            disabled={relocating}
            className="py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60"
          >
            <Truck className="w-4 h-4" />
            {relocating
              ? '...'
              : lang === 'ar'
              ? 'نقل المتاجر والدليفري التجريبي حول هذا الموقع'
              : 'Move Demo Stores & Riders Here'}
          </button>
        </div>

        {/* Center-Pin Interactive Map */}
        <div className="space-y-1.5">
          <CartoMap
            center={{ lat: draft.lat, lng: draft.lng }}
            markers={[]}
            pickerMode={true}
            onCenterChange={(lat, lng) => reverseLookup(lat, lng)}
            heightClass="h-60"
          />
          <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
            <span>
              {reversing
                ? lang === 'ar'
                  ? 'جاري قراءة اسم الشارع والمنطقة...'
                  : 'Resolving street & district...'
                : `GPS: ${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`}
            </span>
            <span className="text-teal-700 font-bold">
              {lang === 'ar'
                ? 'حرّك الخريطة أو انقر في أي نقطة'
                : 'Drag map or tap any point'}
            </span>
          </div>
        </div>

        {/* Structured Address Details */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-teal-600" />
              {lang === 'ar' ? 'تفاصيل العنوان الدقيقة' : 'Exact Address Details'}
            </span>
            <div className="flex gap-1.5">
              {(lang === 'ar'
                ? ['المنزل', 'العمل', 'أخرى']
                : ['Home', 'Work', 'Other']
              ).map((lbl) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => setLabelChoice(lbl)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    labelChoice === lbl
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <input
            type="text"
            value={draft.address}
            onChange={(e) => setDraft({ ...draft, address: e.target.value })}
            placeholder={
              lang === 'ar'
                ? 'اسم الشارع والمنطقة (مكتشف تلقائياً أو اكتبه يدوياً)'
                : 'Street & neighborhood'
            }
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
          />

          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={draft.building ?? ''}
              onChange={(e) => setDraft({ ...draft, building: e.target.value })}
              placeholder={lang === 'ar' ? 'رقم العمارة / المبنى' : 'Building'}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <input
              type="text"
              value={draft.floor ?? ''}
              onChange={(e) => setDraft({ ...draft, floor: e.target.value })}
              placeholder={lang === 'ar' ? 'الدور' : 'Floor'}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <input
              type="text"
              value={draft.apartment ?? ''}
              onChange={(e) => setDraft({ ...draft, apartment: e.target.value })}
              placeholder={lang === 'ar' ? 'الشقة' : 'Apt'}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
          </div>

          <input
            type="text"
            value={draft.landmark ?? ''}
            onChange={(e) => setDraft({ ...draft, landmark: e.target.value })}
            placeholder={
              lang === 'ar'
                ? 'علامة مميزة أو تعليمات الوصول (مثلاً: بجوار صيدلية ...)'
                : 'Nearest landmark / gate instructions'
            }
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
          />
        </div>

        {/* Saved Addresses */}
        {savedAddresses.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              {lang === 'ar' ? 'عناوينك المحفوظة' : 'Saved Addresses'}
            </div>
            <div className="flex flex-wrap gap-2">
              {savedAddresses.map((addr) => (
                <button
                  key={addr.id}
                  type="button"
                  onClick={() => {
                    setLabelChoice(addr.label);
                    setDraft({
                      lat: addr.lat,
                      lng: addr.lng,
                      address: addr.addressText,
                      label: addr.label,
                      building: addr.building,
                      floor: addr.floor,
                      apartment: addr.apartment,
                      landmark: addr.landmark,
                    });
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-teal-50 hover:text-teal-800 text-xs font-bold border border-slate-200 transition"
                >
                  📍 {addr.label}: {addr.addressText.slice(0, 28)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Footer Confirm */}
        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            onClick={handleSaveToAddresses}
            disabled={saving}
            className="px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold"
          >
            {saving
              ? '...'
              : lang === 'ar'
              ? 'حفظ في عناويني'
              : 'Save Address'}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm({ ...draft, label: labelChoice });
              onClose();
            }}
            className="flex-1 py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg"
          >
            <Check className="w-4 h-4" />
            {lang === 'ar'
              ? 'تأكيد موقع التوصيل'
              : 'Confirm Delivery Location'}
          </button>
        </div>
      </div>
    </div>
  );
}
