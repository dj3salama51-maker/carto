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

export interface MapPolylineSegment {
  coords: Array<[number, number]>;
  color?: string;
  dashArray?: string;
  weight?: number;
  opacity?: number;
}

interface CartoMapProps {
  center: { lat: number; lng: number };
  markers: MapMarker[];
  polyline?: Array<[number, number]>;
  polylines?: MapPolylineSegment[];
  onSelectPoint?: (lat: number, lng: number) => void;
  pickerMode?: boolean;
  onCenterChange?: (lat: number, lng: number) => void;
  heightClass?: string;
}

export function CartoMap({
  center,
  markers,
  polyline,
  polylines,
  onSelectPoint,
  pickerMode = false,
  onCenterChange,
  heightClass = 'h-64',
}: CartoMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const lastProgrammaticCenter = useRef<{ lat: number; lng: number }>(center);
  const lastFitSignatureRef = useRef<string>('');
  const suppressMoveEnd = useRef(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: pickerMode ? 16 : 14,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // Handle click & picker-mode map drag events
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (pickerMode) {
        map.panTo(e.latlng, { animate: true });
      }
      onSelectPoint?.(e.latlng.lat, e.latlng.lng);
    };

    const handleMoveEnd = () => {
      if (!pickerMode) return;
      if (suppressMoveEnd.current) {
        suppressMoveEnd.current = false;
        return;
      }
      const c = map.getCenter();
      lastProgrammaticCenter.current = { lat: c.lat, lng: c.lng };
      onCenterChange?.(Number(c.lat.toFixed(6)), Number(c.lng.toFixed(6)));
    };

    map.on('click', handleClick);
    map.on('moveend', handleMoveEnd);
    return () => {
      map.off('click', handleClick);
      map.off('moveend', handleMoveEnd);
    };
  }, [onSelectPoint, onCenterChange, pickerMode]);

  // Smooth flyTo when external center jumps (e.g. search result or Real GPS)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const diffLat = Math.abs(center.lat - lastProgrammaticCenter.current.lat);
    const diffLng = Math.abs(center.lng - lastProgrammaticCenter.current.lng);
    if (pickerMode && (diffLat > 0.0001 || diffLng > 0.0001)) {
      lastProgrammaticCenter.current = center;
      suppressMoveEnd.current = true;
      map.flyTo([center.lat, center.lng], Math.max(map.getZoom(), 16), {
        duration: 0.65,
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
        ? `<span style="position:absolute;inset:-6px;border-radius:9999px;background:${
            m.color ?? '#10B981'
          };opacity:0.35;animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>`
        : '';

      const icon = L.divIcon({
        className: 'carto-div-icon',
        html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:38px;">
          ${ringHtml}
          <div style="position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9999px;background:${
            m.color ?? '#0F766E'
          };color:#fff;font-size:18px;border:3px solid #fff;box-shadow:0 6px 16px rgba(15,23,42,0.3)">${m.emoji}</div>
        </div>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      });

      L.marker([m.lat, m.lng], { icon })
        .bindPopup(`<div style="font-family:Cairo,sans-serif;font-weight:700">${m.label}</div>`)
        .addTo(group);
    }

    if (polylines && polylines.length > 0) {
      for (const seg of polylines) {
        if (seg.coords.length >= 2) {
          L.polyline(seg.coords, {
            color: seg.color ?? '#0F766E',
            weight: seg.weight ?? 4,
            dashArray: seg.dashArray,
            opacity: seg.opacity ?? 0.92,
          }).addTo(group);
        }
      }
    } else if (polyline && polyline.length >= 2) {
      L.polyline(polyline, {
        color: '#0F766E',
        weight: 4,
        dashArray: '8 6',
      }).addTo(group);
    }

    if (!pickerMode) {
      const signature = markers.map((m) => m.id).sort().join(',');
      if (markers.length > 1) {
        if (lastFitSignatureRef.current !== signature) {
          lastFitSignatureRef.current = signature;
          const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng]));
          map.fitBounds(bounds, { padding: [42, 42], maxZoom: 15 });
        }
      } else {
        lastFitSignatureRef.current = signature;
        map.setView([center.lat, center.lng], map.getZoom());
      }
    }
  }, [center.lat, center.lng, markers, polyline, polylines, pickerMode]);

  return (
    <div className={`relative w-full rounded-2xl overflow-hidden border border-slate-200 shadow-inner ${heightClass}`}>
      <div ref={containerRef} className="w-full h-full" />
      {pickerMode && (
        <div className="pointer-events-none absolute inset-0 z-[400] flex items-center justify-center">
          <div className="-translate-y-4 flex flex-col items-center">
            <div className="w-10 h-10 rounded-full bg-teal-600 text-white border-[3px] border-white shadow-xl flex items-center justify-center text-lg">
              📍
            </div>
            <div className="w-2.5 h-2.5 bg-teal-900/40 rounded-full blur-[1px] mt-0.5" />
          </div>
        </div>
      )}
    </div>
  );
}
