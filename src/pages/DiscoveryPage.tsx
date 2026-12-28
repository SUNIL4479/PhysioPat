import { LocateFixed, Map as MapIcon, List, Search, Star } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DiscoveryMap } from '../components/DiscoveryMap';
import type { AppRoute } from '../components/Navbar';
import { SafeAvatar } from '../components/StatusText';
import { apiRequest } from '../lib/api';
import { loadGoogleMaps, type GoogleMapsApi } from '../lib/googleMaps';
import type { PhysiotherapistSummary, ServiceCategory } from '../types';

export function DiscoveryPage({
  initialQuery,
  initialSpecialty = '',
  navigate,
}: {
  initialQuery: string;
  initialSpecialty?: string;
  navigate: (route: AppRoute) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [lat, setLat] = useState<number | null>(initialQuery ? null : 12.9716);
  const [lng, setLng] = useState<number | null>(initialQuery ? null : 77.5946);
  const [centerLabel, setCenterLabel] = useState(initialQuery || 'Bengaluru Central');
  const [radiusKm, setRadiusKm] = useState<number>(25);
  const [specialization, setSpecialization] = useState(initialSpecialty);
  const [minExperience, setMinExperience] = useState(0);
  const [minRating, setMinRating] = useState(0);
  const [availableOnly, setAvailableOnly] = useState(true);
  const [sort, setSort] = useState<'distance' | 'rating' | 'experience'>('distance');
  const [viewMode, setViewMode] = useState<'split' | 'list' | 'map'>('split');

  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [physios, setPhysios] = useState<PhysiotherapistSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [geoStatus, setGeoStatus] = useState('');
  const locationInputRef = useRef<HTMLInputElement>(null);
  const googleMapsRef = useRef<GoogleMapsApi | null>(null);

  useEffect(() => {
    setSpecialization(initialSpecialty);
  }, [initialSpecialty]);

  useEffect(() => {
    let active = true;
    let autocompleteListener: { remove(): void } | null = null;
    loadGoogleMaps().then((maps) => {
      if (!active || !maps || !locationInputRef.current || !maps.places?.Autocomplete) return;
      googleMapsRef.current = maps;
      const autocomplete = new maps.places.Autocomplete(locationInputRef.current, {
        fields: ['geometry', 'name', 'formatted_address'],
        componentRestrictions: { country: 'in' },
      });
      autocompleteListener = autocomplete.addListener('place_changed', () => {
        const place = autocomplete.getPlace();
        const loc = place.geometry?.location;
        if (!loc) return;
        const label = place.name || place.formatted_address || '';
        setQuery(label);
        setLat(loc.lat());
        setLng(loc.lng());
        setCenterLabel(label);
        setGeoStatus('Location selected from Google Maps.');
      });
    });
    return () => {
      active = false;
      autocompleteListener?.remove();
    };
  }, []);

  useEffect(() => {
    apiRequest<{ categories: ServiceCategory[] }>('/categories')
      .then((res) => setCategories(res.categories || []))
      .catch(() => {});
  }, []);

  const fetchNearby = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim() && (lat === null || lng === null)) params.set('q', query.trim());
      if (lat !== null && lng !== null) {
        params.set('lat', String(lat));
        params.set('lng', String(lng));
      }
      params.set('radius_km', String(radiusKm));
      if (specialization) params.set('specialization', specialization);
      if (minExperience > 0) params.set('min_experience', String(minExperience));
      if (minRating > 0) params.set('min_rating', String(minRating));
      if (availableOnly) params.set('available_only', 'true');
      params.set('sort', sort);

      const res = await apiRequest<{
        items: PhysiotherapistSummary[];
        center: { lat: number; lng: number; label: string } | null;
      }>(`/physiotherapists/nearby?${params.toString()}`);

      setPhysios(res.items || []);
      if (res.center) {
        setCenterLabel(res.center.label);
      }
      if (res.items?.length) {
        setSelectedId((prev) => (res.items.some((i) => i.id === prev) ? prev : res.items[0].id));
      } else {
        setSelectedId(null);
      }
    } catch {
      setPhysios([]);
    } finally {
      setLoading(false);
    }
  }, [query, lat, lng, radiusKm, specialization, minExperience, minRating, availableOnly, sort]);

  useEffect(() => {
    fetchNearby();
  }, [fetchNearby]);

  const handleUseBrowserLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus('Browser geolocation unavailable. Enter locality or PIN code manually.');
      return;
    }
    setGeoStatus('Requesting location permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setQuery('');
        setLat(pos.coords.latitude);
        setLng(pos.coords.longitude);
        setCenterLabel('Your Current GPS Location');
        setGeoStatus('Location updated from GPS.');
      },
      () => {
        setGeoStatus('Location permission denied. Enter your locality, city, or PIN code manually.');
      },
      { timeout: 6000 }
    );
  };

  const handleManualLocationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setLat(null);
      setLng(null);
      setCenterLabel('All Service Regions');
      return;
    }

    const maps = googleMapsRef.current ?? (await loadGoogleMaps());
    if (maps?.Geocoder) {
      const coords = await new Promise<{ lat: number; lng: number; label: string } | null>((resolve) => {
        new maps.Geocoder!().geocode({ address: query.trim(), region: 'IN' }, (results, status) => {
          const first = results?.[0];
          if (status === 'OK' && first) {
            resolve({
              lat: first.geometry.location.lat(),
              lng: first.geometry.location.lng(),
              label: first.formatted_address || query.trim(),
            });
          } else {
            resolve(null);
          }
        });
      });
      if (coords) {
        setLat(coords.lat);
        setLng(coords.lng);
        setCenterLabel(coords.label);
        setGeoStatus('Location resolved by Google Maps.');
        return;
      }
    }

    const geo = await apiRequest<{ match: { lat: number; lng: number; label: string } | null }>(
      `/geo/lookup?q=${encodeURIComponent(query.trim())}`
    );
    if (geo.match) {
      setLat(geo.match.lat);
      setLng(geo.match.lng);
      setCenterLabel(geo.match.label);
      setGeoStatus('');
    } else {
      setLat(null);
      setLng(null);
      setCenterLabel(query.trim());
      setGeoStatus('Showing text matches across cities.');
    }
  };

  const applyPreset = (label: string, presetLat: number, presetLng: number) => {
    setQuery(label);
    setLat(presetLat);
    setLng(presetLng);
    setCenterLabel(label);
    setGeoStatus('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header & View Mode */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Find Nearby Physiotherapists
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Verified home-visit clinicians sorted by approximate distance. Exact residential addresses remain private.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              viewMode === 'split' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Split View
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <List className="w-3.5 h-3.5" /> List
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'map' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" /> Map
          </button>
        </div>
      </div>

      {/* Search & Filter Workspace Bar */}
      <div className="border border-slate-200 rounded-2xl bg-white p-4 sm:p-5 space-y-4">
        <form onSubmit={handleManualLocationSubmit} className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={locationInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search locality, city, PIN code (e.g., Indiranagar, 560038, Bandra, Saket)"
              className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap cursor-pointer"
          >
            Search Location
          </button>
          <button
            type="button"
            onClick={handleUseBrowserLocation}
            className="px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <LocateFixed className="w-3.5 h-3.5 text-teal-700" />
            Use Current GPS
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>Quick regions:</span>
          <button
            type="button"
            onClick={() => applyPreset('Indiranagar, Bengaluru', 12.9784, 77.6408)}
            className="text-slate-700 hover:text-teal-800 underline underline-offset-4 cursor-pointer"
          >
            Bengaluru (Indiranagar)
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => applyPreset('Koramangala, Bengaluru', 12.9352, 77.6245)}
            className="text-slate-700 hover:text-teal-800 underline underline-offset-4 cursor-pointer"
          >
            Bengaluru (Koramangala)
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => applyPreset('Bandra West, Mumbai', 19.0596, 72.8295)}
            className="text-slate-700 hover:text-teal-800 underline underline-offset-4 cursor-pointer"
          >
            Mumbai (Bandra)
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => applyPreset('Saket, New Delhi', 28.5245, 77.2066)}
            className="text-slate-700 hover:text-teal-800 underline underline-offset-4 cursor-pointer"
          >
            New Delhi (Saket)
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setLat(null);
              setLng(null);
              setCenterLabel('All India');
            }}
            className="text-slate-700 hover:text-teal-800 underline underline-offset-4 cursor-pointer"
          >
            Show All Cities
          </button>
          {geoStatus && <span className="text-teal-800 ml-auto">{geoStatus}</span>}
        </div>

        {/* Interactive Specialization Filter Tabs */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSpecialization('')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              specialization === '' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Specialties
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSpecialization(c.slug)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                specialization === c.slug ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Numeric Filters Row */}
        <div className="pt-2 border-t border-slate-100 grid grid-cols-2 md:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Search Radius</label>
            <select
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value={10}>Within 10 km</option>
              <option value={25}>Within 25 km</option>
              <option value={50}>Within 50 km</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Min Experience</label>
            <select
              value={minExperience}
              onChange={(e) => setMinExperience(Number(e.target.value))}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value={0}>Any Experience</option>
              <option value={5}>5+ Years</option>
              <option value={10}>10+ Years</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Minimum Rating</label>
            <select
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value={0}>All Ratings</option>
              <option value={4}>4.0+ Stars</option>
              <option value={4.5}>4.5+ Stars</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Sort Results</label>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as 'distance' | 'rating' | 'experience')}
              className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="distance">Nearest Distance</option>
              <option value="rating">Highest Rated</option>
              <option value="experience">Most Experienced</option>
            </select>
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-xs text-slate-700 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              <span>Open slots only</span>
            </label>
          </div>
        </div>
      </div>

      {/* Results Area */}
      <div className={`grid gap-6 ${viewMode === 'split' ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
        {viewMode !== 'map' && (
          <div className={viewMode === 'split' ? 'lg:col-span-7 space-y-4' : 'space-y-4'}>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-mono tabular-nums">
                {loading ? 'Searching nearby clinicians...' : `${physios.length} verified physiotherapists found`}
              </span>
              <span>Active center: {centerLabel}</span>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((s) => (
                  <div key={s} className="h-36 border border-slate-200 rounded-2xl bg-slate-50 animate-pulse" />
                ))}
              </div>
            ) : physios.length === 0 ? (
              <div className="border border-slate-200 rounded-2xl p-8 text-center bg-white">
                <p className="text-sm font-semibold text-slate-900 mb-1">No verified physiotherapists in this radius</p>
                <p className="text-xs text-slate-600 mb-4">
                  Try increasing the search radius to 50 km or clearing city/specialization filters.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setRadiusKm(50);
                    setSpecialization('');
                    setMinExperience(0);
                    setMinRating(0);
                    setQuery('');
                    setLat(null);
                    setLng(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
                >
                  Show All Verified Clinicians
                </button>
              </div>
            ) : (
              physios.map((p) => {
                const isSelected = selectedId === p.id;
                return (
                  <article
                    key={p.id}
                    onClick={() => setSelectedId(p.id)}
                    className={`border rounded-2xl p-5 bg-white transition-all duration-150 cursor-pointer ${
                      isSelected
                        ? 'border-teal-700 ring-1 ring-teal-700/20 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex items-start gap-4 min-w-0">
                        <SafeAvatar src={p.photoUrl} alt={p.fullName} className="w-16 h-16 rounded-xl object-cover" />
                        <div className="min-w-0">
                          <h2 className="text-base font-semibold text-slate-900">{p.fullName}</h2>
                          <p className="text-xs text-slate-600 mt-0.5">
                            {p.qualifications.map((q) => q.degree).join(' · ') || 'Licensed Physiotherapist'}
                            {' · '}
                            <span className="font-mono tabular-nums">{p.yearsExperience} yrs exp</span>
                          </p>
                          <p className="text-xs text-slate-500 mt-1">
                            {p.specializations.map((s) => s.name).join(' · ')}
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-900 font-semibold">
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                              {p.ratingAvg.toFixed(1)} ({p.reviewCount})
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {p.locality}, {p.city}
                            </span>
                            {p.distanceKm !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-teal-800 font-semibold">
                                  ~{p.distanceKm} km away
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{p.openSlotCount} open slots</span>
                          </div>
                        </div>
                      </div>

                      <div className="sm:text-right shrink-0 flex sm:flex-col items-center sm:items-end justify-between gap-2">
                        <div>
                          <p className="text-[11px] text-slate-500">Consultation from</p>
                          <p className="text-base font-bold font-mono tabular-nums text-slate-900">
                            ₹{p.consultationFeeMin}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate({ name: 'physio-profile', physioId: p.id });
                          }}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          View Profile
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}

        {viewMode !== 'list' && (
          <div className={viewMode === 'split' ? 'lg:col-span-5 lg:sticky lg:top-20 self-start' : ''}>
            <DiscoveryMap
              centerLat={lat ?? 12.9716}
              centerLng={lng ?? 77.5946}
              centerLabel={centerLabel}
              radiusKm={radiusKm}
              physios={physios}
              selectedId={selectedId}
              onSelectPhysio={setSelectedId}
              onViewProfile={(id) => navigate({ name: 'physio-profile', physioId: id })}
            />
          </div>
        )}
      </div>
    </div>
  );
}
