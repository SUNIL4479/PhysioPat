import { ExternalLink, LocateFixed, MapPin, Minus, Plus, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  hasGoogleMapsKey,
  loadGoogleMaps,
  type GoogleMapInfoWindow,
  type GoogleMapInstance,
  type GoogleMapsApi,
} from '../lib/googleMaps';
import type { PhysiotherapistSummary } from '../types';
import { SafeAvatar } from './StatusText';

interface DiscoveryMapProps {
  centerLat: number;
  centerLng: number;
  centerLabel: string;
  radiusKm: number;
  physios: PhysiotherapistSummary[];
  selectedId: string | null;
  onSelectPhysio: (id: string) => void;
  onViewProfile: (id: string) => void;
}

export function DiscoveryMap({
  centerLat,
  centerLng,
  centerLabel,
  radiusKm,
  physios,
  selectedId,
  onSelectPhysio,
  onViewProfile,
}: DiscoveryMapProps) {
  const [zoom, setZoom] = useState(1);
  const [mapsApi, setMapsApi] = useState<GoogleMapsApi | null>(null);
  const [mapsUnavailable, setMapsUnavailable] = useState(!hasGoogleMapsKey());
  const googleContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<GoogleMapInstance | null>(null);
  const markersRef = useRef<Array<{ remove(): void }>>([]);
  const overlaysRef = useRef<Array<{ setMap(map: unknown): void }>>([]);
  const infoWindowRef = useRef<GoogleMapInfoWindow | null>(null);
  const onSelectRef = useRef(onSelectPhysio);
  const onViewRef = useRef(onViewProfile);

  useEffect(() => {
    onSelectRef.current = onSelectPhysio;
    onViewRef.current = onViewProfile;
  }, [onSelectPhysio, onViewProfile]);

  useEffect(() => {
    let active = true;
    loadGoogleMaps().then((api) => {
      if (!active) return;
      if (api) setMapsApi(api);
      else setMapsUnavailable(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const selected = useMemo(
    () => physios.find((p) => p.id === selectedId) || physios[0] || null,
    [physios, selectedId]
  );

  useEffect(() => {
    if (!mapsApi || !googleContainerRef.current || mapInstanceRef.current) return;
    const map = new mapsApi.Map(googleContainerRef.current, {
      center: { lat: centerLat, lng: centerLng },
      zoom: 12,
      disableDefaultUI: true,
      gestureHandling: 'greedy',
      clickableIcons: false,
      backgroundColor: '#f8fafc',
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      zoomControl: false,
    });
    mapInstanceRef.current = map;
    infoWindowRef.current = new mapsApi.InfoWindow({ disableAutoPan: false });
    return () => {
      infoWindowRef.current?.close();
      infoWindowRef.current = null;
      mapInstanceRef.current = null;
    };
  }, [mapsApi]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!mapsApi || !map) return;

    for (const marker of markersRef.current) marker.remove();
    for (const overlay of overlaysRef.current) overlay.setMap(null);
    markersRef.current = [];
    overlaysRef.current = [];
    infoWindowRef.current?.close();

    const circle = new mapsApi.Circle({
      map,
      center: { lat: centerLat, lng: centerLng },
      radius: radiusKm * 1000,
      strokeColor: '#0f766e',
      strokeOpacity: 0.55,
      strokeWeight: 1.5,
      fillColor: '#0f766e',
      fillOpacity: 0.06,
    });
    overlaysRef.current.push(circle);

    const centerMarker = new mapsApi.Marker({
      map,
      position: { lat: centerLat, lng: centerLng },
      title: centerLabel,
      zIndex: 20,
      icon: {
        path: mapsApi.SymbolPath.CIRCLE,
        scale: 9,
        fillColor: '#0369a1',
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2.5,
      },
    });
    markersRef.current.push({
      remove: () => {
        mapsApi.event.clearInstanceListeners(centerMarker);
        centerMarker.setMap(null);
      },
    });

    const bounds = new mapsApi.LatLngBounds();
    const deltaLat = radiusKm / 111.32;
    const deltaLng = radiusKm / (111.32 * Math.max(0.2, Math.cos((centerLat * Math.PI) / 180)));
    bounds.extend({ lat: centerLat - deltaLat, lng: centerLng - deltaLng });
    bounds.extend({ lat: centerLat + deltaLat, lng: centerLng + deltaLng });

    for (const p of physios) {
      const isSelected = selected?.id === p.id;
      const marker = new mapsApi.Marker({
        map,
        position: { lat: p.approxLat, lng: p.approxLng },
        title: `${p.fullName} (${p.locality}, ${p.city})`,
        zIndex: isSelected ? 15 : 10,
        icon: {
          path: mapsApi.SymbolPath.CIRCLE,
          scale: isSelected ? 13 : 10,
          fillColor: isSelected ? '#0f766e' : '#ffffff',
          fillOpacity: 1,
          strokeColor: '#0f766e',
          strokeWeight: isSelected ? 3 : 2,
        },
        label: {
          text: p.distanceKm !== null ? String(p.distanceKm) : 'Dr',
          color: isSelected ? '#ffffff' : '#115e59',
          fontSize: '10px',
          fontWeight: '600',
        },
      });
      const listener = marker.addListener('click', () => {
        onSelectRef.current(p.id);
        const info = infoWindowRef.current;
        if (info) {
          const content = document.createElement('div');
          content.className = 'p-1 max-w-[220px] font-sans';
          const name = document.createElement('p');
          name.className = 'text-sm font-semibold text-slate-900';
          name.textContent = p.fullName;
          const meta = document.createElement('p');
          meta.className = 'text-xs text-slate-600 mt-0.5';
          meta.textContent = [p.locality, p.distanceKm !== null ? `~${p.distanceKm} km` : null, `★ ${p.ratingAvg.toFixed(1)}`]
            .filter(Boolean)
            .join(' · ');
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'mt-2 px-2.5 py-1 text-xs font-semibold text-white bg-teal-700 rounded-md cursor-pointer';
          button.textContent = 'View & Request';
          button.addEventListener('click', () => onViewRef.current(p.id));
          content.append(name, meta, button);
          info.setContent(content);
          info.open({ map, anchor: marker });
        }
      });
      markersRef.current.push({
        remove: () => {
          listener.remove();
          mapsApi.event.clearInstanceListeners(marker);
          marker.setMap(null);
        },
      });
      bounds.extend({ lat: p.approxLat, lng: p.approxLng });
    }

    map.fitBounds(bounds, 36);
  }, [mapsApi, centerLat, centerLng, centerLabel, radiusKm, physios, selected]);

  const handleZoomIn = () => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setZoom(Math.min(20, mapInstanceRef.current.getZoom() + 1));
    } else {
      setZoom((z) => Math.min(2.2, Math.round((z + 0.2) * 10) / 10));
    }
  };

  const handleZoomOut = () => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setZoom(Math.max(3, mapInstanceRef.current.getZoom() - 1));
    } else {
      setZoom((z) => Math.max(0.6, Math.round((z - 0.2) * 10) / 10));
    }
  };

  const handleResetView = () => {
    if (mapsApi && mapInstanceRef.current) {
      const bounds = new mapsApi.LatLngBounds();
      const deltaLat = radiusKm / 111.32;
      const deltaLng = radiusKm / (111.32 * Math.max(0.2, Math.cos((centerLat * Math.PI) / 180)));
      bounds.extend({ lat: centerLat - deltaLat, lng: centerLng - deltaLng });
      bounds.extend({ lat: centerLat + deltaLat, lng: centerLng + deltaLng });
      mapInstanceRef.current.fitBounds(bounds, 36);
    } else {
      setZoom(1);
    }
  };

  const width = 620;
  const height = 430;
  const cx = width / 2;
  const cy = height / 2;
  const maxSpanKm = Math.max(radiusKm * 1.25, 12) / zoom;
  const pxPerKm = Math.min(cx, cy) / maxSpanKm;
  const project = (lat: number, lng: number) => {
    const dLatKm = (lat - centerLat) * 111.32;
    const dLngKm = (lng - centerLng) * 111.32 * Math.cos((centerLat * Math.PI) / 180);
    return { x: cx + dLngKm * pxPerKm, y: cy - dLatKm * pxPerKm };
  };
  const ringRadiiKm = [Math.round(radiusKm * 0.4), radiusKm].filter((r) => r > 0);

  return (
    <div className="border border-slate-200 rounded-2xl bg-white overflow-hidden flex flex-col shadow-2xs">
      <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-slate-600 min-w-0">
          <LocateFixed className="w-4 h-4 text-teal-700 shrink-0" />
          <span className="font-semibold text-slate-900 truncate">{centerLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap text-slate-500">
            {centerLat.toFixed(3)}, {centerLng.toFixed(3)}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleZoomOut}
            className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
            aria-label="Zoom out map"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="px-2 py-1 text-xs font-mono border border-slate-200 rounded-md bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
          >
            {radiusKm} km
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
            aria-label="Zoom in map"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="relative w-full aspect-[10/7] bg-slate-50 select-none overflow-hidden">
        {mapsApi ? (
          <div ref={googleContainerRef} className="w-full h-full" aria-label="Interactive Google Map of nearby physiotherapists" />
        ) : (
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full">
            <defs>
              <pattern id="minorGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#e2e8f0" strokeOpacity="0.55" strokeWidth="0.7" />
              </pattern>
              <pattern id="majorGrid" width="96" height="96" patternUnits="userSpaceOnUse">
                <rect width="96" height="96" fill="url(#minorGrid)" />
                <path d="M 96 0 L 0 0 0 96" fill="none" stroke="#cbd5e1" strokeOpacity="0.65" strokeWidth="1" />
              </pattern>
              <radialGradient id="radiusFill" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#0f766e" stopOpacity="0.09" />
                <stop offset="100%" stopColor="#0f766e" stopOpacity="0.02" />
              </radialGradient>
            </defs>

            <rect width={width} height={height} fill="#f8fafc" />
            <rect width={width} height={height} fill="url(#majorGrid)" />

            <path
              d={`M 0 ${cy - 65} Q ${cx - 80} ${cy - 40}, ${cx} ${cy} T ${width} ${cy + 50}`}
              fill="none"
              stroke="#cbd5e1"
              strokeOpacity="0.55"
              strokeWidth="2.5"
            />
            <path
              d={`M ${cx - 95} 0 Q ${cx - 40} ${cy - 50}, ${cx + 20} ${cy + 40} T ${cx + 120} ${height}`}
              fill="none"
              stroke="#cbd5e1"
              strokeOpacity="0.45"
              strokeWidth="2"
            />

            {ringRadiiKm.map((km, idx) => {
              const rPx = km * pxPerKm;
              const isOuter = idx === ringRadiiKm.length - 1;
              return (
                <g key={km}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rPx}
                    fill={isOuter ? 'url(#radiusFill)' : 'none'}
                    stroke="#0f766e"
                    strokeOpacity={isOuter ? 0.45 : 0.25}
                    strokeDasharray={isOuter ? '5 4' : '2 4'}
                    strokeWidth={isOuter ? '1.5' : '1'}
                  />
                  <rect x={cx + 6} y={cy - rPx + 4} width="42" height="16" rx="4" fill="#ffffff" fillOpacity="0.9" />
                  <text x={cx + 10} y={cy - rPx + 15} className="fill-teal-900 text-[10px] font-mono font-medium">
                    {km} km
                  </text>
                </g>
              );
            })}

            <g>
              <circle cx={cx} cy={cy} r="13" fill="#0369a1" fillOpacity="0.16" />
              <circle cx={cx} cy={cy} r="6" fill="#0369a1" stroke="#ffffff" strokeWidth="2.2" />
            </g>

            {physios.map((p) => {
              const pos = project(p.approxLat, p.approxLng);
              const clampedX = Math.max(28, Math.min(width - 28, pos.x));
              const clampedY = Math.max(28, Math.min(height - 28, pos.y));
              const isSelected = selected?.id === p.id;
              return (
                <g
                  key={p.id}
                  transform={`translate(${clampedX}, ${clampedY})`}
                  onClick={() => onSelectPhysio(p.id)}
                  className="cursor-pointer"
                >
                  {isSelected && <circle r="22" fill="#0f766e" fillOpacity="0.15" />}
                  <circle
                    r={isSelected ? 15 : 12}
                    fill={isSelected ? '#0f766e' : '#ffffff'}
                    stroke="#0f766e"
                    strokeWidth={isSelected ? 2.5 : 1.8}
                  />
                  <text
                    textAnchor="middle"
                    dy="3.5"
                    className={`text-[10px] font-mono font-semibold ${isSelected ? 'fill-white' : 'fill-teal-900'}`}
                  >
                    {p.distanceKm !== null ? `${p.distanceKm}` : 'Dr'}
                  </text>
                </g>
              );
            })}
          </svg>
        )}

        <div className="absolute top-3 left-3 bg-white/95 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-600 flex items-center gap-3 shadow-2xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-700 inline-block" /> Search Center
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-teal-700 bg-white inline-block" /> Clinician (km)
          </span>
        </div>

        {mapsUnavailable && (
          <div className="absolute bottom-3 left-3 bg-white/95 border border-slate-200 rounded-lg px-2.5 py-1 text-[10px] text-slate-500 shadow-2xs">
            Schematic view · set VITE_GOOGLE_MAPS_API_KEY for live Google Maps
          </div>
        )}
      </div>

      {selected ? (
        <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <SafeAvatar src={selected.photoUrl} alt={selected.fullName} className="w-12 h-12 rounded-xl object-cover" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">{selected.fullName}</p>
              <div className="flex items-center gap-2 text-xs text-slate-600 truncate mt-0.5">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-teal-700" /> {selected.locality}
                </span>
                {selected.distanceKm !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-teal-800 font-medium">{selected.distanceKm} km</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-900">
                  <Star className="w-3 h-3 fill-amber-400 text-amber-500" /> {selected.ratingAvg.toFixed(1)}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">Approximate area shown to protect privacy</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${selected.approxLat},${selected.approxLng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 text-teal-700 hover:bg-teal-50 rounded-lg"
              title="Open approximate area in Google Maps"
              aria-label="Open approximate area in Google Maps"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => onViewProfile(selected.id)}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap cursor-pointer"
            >
              View & Request
            </button>
          </div>
        </div>
      ) : (
        <div className="p-4 bg-white border-t border-slate-200 text-xs text-slate-500">
          No verified physiotherapists match the selected radius and filters. Try expanding to 25 km or 50 km.
        </div>
      )}
    </div>
  );
}
