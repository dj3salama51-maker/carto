import { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  emoji: string;
  color?: string;
  pulse?: boolean;
}

interface CartoMapProps {
  center: { lat: number; lng: number };
  markers: MapMarker[];
  polylines?: Array<Array<[number, number]>>;
  pickerMode?: boolean;
  pinEmoji?: string;
  pickerHint?: string;
  onCenterChange?: (lat: number, lng: number) => void;
  onSelectPoint?: (lat: number, lng: number) => void;
  heightClass?: string;
}

export function CartoMap({
  center,
  markers,
  polylines,
  pickerMode = false,
  pinEmoji = '🏪',
  pickerHint = 'انقر أو اسحب الخريطة لتثبيت الموقع',
  onCenterChange,
  onSelectPoint,
  heightClass = 'h-80',
}: CartoMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const lastProgrammaticCenter = useRef<{ lat: number; lng: number }>(center);
  const ignoreMoveEndUntilRef = useRef<number>(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [center.lat, center.lng],
      zoom: pickerMode ? 15 : 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = group;

    // Ensure tiles and click coordinates stay accurate when mounted inside modals
    const sizeTimer1 = setTimeout(() => {
      map.invalidateSize();
    }, 120);
    const sizeTimer2 = setTimeout(() => {
      map.invalidateSize();
    }, 350);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        map.invalidateSize();
      });
      ro.observe(el);
    }

    return () => {
      clearTimeout(sizeTimer1);
      clearTimeout(sizeTimer2);
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: L.LeafletMouseEvent) => {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      if (pickerMode) {
        lastProgrammaticCenter.current = { lat, lng };
        ignoreMoveEndUntilRef.current = Date.now() + 450;
        map.panTo([lat, lng], { animate: true });
        onCenterChange?.(lat, lng);
      }
      onSelectPoint?.(lat, lng);
    };

    const handleMoveEnd = () => {
      if (!pickerMode) return;
      if (Date.now() < ignoreMoveEndUntilRef.current) {
        return;
      }
      const c = map.getCenter();
      const lat = Number(c.lat.toFixed(6));
      const lng = Number(c.lng.toFixed(6));
      lastProgrammaticCenter.current = { lat, lng };
      onCenterChange?.(lat, lng);
    };

    map.on('click', handleClick);
    map.on('moveend', handleMoveEnd);
    return () => {
      map.off('click', handleClick);
      map.off('moveend', handleMoveEnd);
    };
  }, [pickerMode, onSelectPoint, onCenterChange]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pickerMode) return;

    const diffLat = Math.abs(center.lat - lastProgrammaticCenter.current.lat);
    const diffLng = Math.abs(center.lng - lastProgrammaticCenter.current.lng);
    if (diffLat > 0.0001 || diffLng > 0.0001) {
      lastProgrammaticCenter.current = center;
      ignoreMoveEndUntilRef.current = Date.now() + 650;
      map.setView([center.lat, center.lng], Math.max(map.getZoom(), 15), {
        animate: true,
      });
    }
  }, [center.lat, center.lng, pickerMode]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();

    for (const m of markers) {
      const ringHtml = m.pulse
        ? `<span style="position:absolute;inset:-5px;border-radius:9999px;background:${
            m.color ?? '#10B981'
          };opacity:0.35;animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>`
        : '';

      const icon = L.divIcon({
        className: 'carto-div-icon',
        html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:34px;height:34px;">
          ${ringHtml}
          <div style="position:relative;display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9999px;background:${
            m.color ?? '#0F172A'
          };color:#fff;font-size:16px;border:2.5px solid #fff;box-shadow:0 4px 10px rgba(0,0,0,0.25)">${m.emoji}</div>
        </div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });

      L.marker([m.lat, m.lng], { icon })
        .bindPopup(`<div style="font-family:Cairo,sans-serif;font-weight:700">${m.label}</div>`)
        .addTo(group);
    }

    if (polylines) {
      for (const line of polylines) {
        if (line.length >= 2) {
          L.polyline(line, {
            color: '#6366F1',
            weight: 3.5,
            dashArray: '6 6',
          }).addTo(group);
        }
      }
    }

    if (!pickerMode && markers.length > 1) {
      const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng]));
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
  }, [markers, polylines, pickerMode]);

  return (
    <div
      className={`relative isolate w-full rounded-2xl overflow-hidden border border-slate-200 ${heightClass}`}
    >
      <div ref={containerRef} className="w-full h-full" />
      {pickerMode && (
        <>
          <div className="pointer-events-none absolute inset-0 z-[400] flex items-center justify-center">
            <div className="-translate-y-4 flex flex-col items-center">
              <div className="w-10 h-10 rounded-full bg-indigo-600 text-white border-[3px] border-white shadow-xl flex items-center justify-center text-lg">
                {pinEmoji}
              </div>
              <div className="w-2.5 h-2.5 bg-indigo-950/40 rounded-full blur-[1px] mt-0.5" />
            </div>
          </div>
          <div className="pointer-events-none absolute bottom-2 inset-x-0 z-[400] flex justify-center px-2">
            <span className="px-2.5 py-1 rounded-full bg-slate-950/75 text-white text-[10px] font-bold shadow">
              {pickerHint}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
