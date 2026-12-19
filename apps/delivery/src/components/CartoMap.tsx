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
  heightClass?: string;
}

export function CartoMap({
  center,
  markers,
  polyline,
  polylines,
  onSelectPoint,
  heightClass = 'h-64',
}: CartoMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const lastFitSignatureRef = useRef<string>('');

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 14,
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
    if (!map) return;

    const handler = (e: L.LeafletMouseEvent) => {
      onSelectPoint?.(e.latlng.lat, e.latlng.lng);
    };

    if (onSelectPoint) {
      map.on('click', handler);
    }
    return () => {
      map.off('click', handler);
    };
  }, [onSelectPoint]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();

    for (const m of markers) {
      const ringHtml = m.pulse
        ? `<span style="position:absolute;inset:-6px;border-radius:9999px;background:${
            m.color ?? '#10B981'
          };opacity:0.35;animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>`
        : '';

      const icon = L.divIcon({
        className: 'carto-div-icon',
        html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:38px;">
          ${ringHtml}
          <div style="position:relative;display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9999px;background:${
            m.color ?? '#0F172A'
          };color:#fff;font-size:18px;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.28)">${m.emoji}</div>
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
            color: seg.color ?? '#10B981',
            weight: seg.weight ?? 4,
            dashArray: seg.dashArray,
            opacity: seg.opacity ?? 0.92,
          }).addTo(group);
        }
      }
    } else if (polyline && polyline.length >= 2) {
      L.polyline(polyline, {
        color: '#10B981',
        weight: 4,
        dashArray: '8 6',
      }).addTo(group);
    }

    const signature = markers.map((m) => m.id).sort().join(',');
    if (markers.length > 1) {
      if (lastFitSignatureRef.current !== signature) {
        lastFitSignatureRef.current = signature;
        const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng]));
        map.fitBounds(bounds, { padding: [38, 38], maxZoom: 15 });
      }
    } else {
      lastFitSignatureRef.current = signature;
      map.setView([center.lat, center.lng], map.getZoom());
    }
  }, [center.lat, center.lng, markers, polyline, polylines]);

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-2xl overflow-hidden border border-slate-300 ${heightClass}`}
    />
  );
}
