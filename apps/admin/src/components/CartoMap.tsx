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
  heightClass?: string;
}

export function CartoMap({
  center,
  markers,
  polylines,
  heightClass = 'h-80',
}: CartoMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 13,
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

    if (markers.length > 1) {
      const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng]));
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
  }, [markers, polylines]);

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-2xl overflow-hidden border border-slate-200 ${heightClass}`}
    />
  );
}
