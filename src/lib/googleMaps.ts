export interface GoogleMapLatLng {
  lat(): number;
  lng(): number;
}

export interface GoogleMapMarker {
  setMap(map: unknown): void;
  setIcon(icon: unknown): void;
  setZIndex(zIndex: number): void;
  addListener(eventName: string, handler: () => void): { remove(): void };
}

export interface GoogleMapCircle {
  setMap(map: unknown): void;
  setRadius(radius: number): void;
}

export interface GoogleMapInfoWindow {
  open(options?: { map?: unknown; anchor?: GoogleMapMarker }): void;
  close(): void;
  setContent(content: string | Node): void;
}

export interface GoogleMapInstance {
  setCenter(latLng: { lat: number; lng: number }): void;
  setZoom(zoom: number): void;
  getZoom(): number;
  fitBounds(bounds: unknown, padding?: number | { top: number; right: number; bottom: number; left: number }): void;
}

export interface GoogleMapsApi {
  Map: new (
    element: HTMLElement,
    options: Record<string, unknown>
  ) => GoogleMapInstance;
  Marker: new (options: Record<string, unknown>) => GoogleMapMarker;
  Circle: new (options: Record<string, unknown>) => GoogleMapCircle;
  InfoWindow: new (options?: Record<string, unknown>) => GoogleMapInfoWindow;
  LatLngBounds: new () => {
    extend(point: { lat: number; lng: number }): unknown;
  };
  SymbolPath: { CIRCLE: number };
  event: { clearInstanceListeners(instance: unknown): void };
  places?: {
    Autocomplete: new (
      input: HTMLInputElement,
      options?: Record<string, unknown>
    ) => {
      addListener(eventName: string, handler: () => void): { remove(): void };
      getPlace(): {
        name?: string;
        formatted_address?: string;
        geometry?: { location?: GoogleMapLatLng };
      };
    };
  };
  Geocoder?: new () => {
    geocode(
      request: Record<string, unknown>,
      callback: (results: Array<{ geometry: { location: GoogleMapLatLng }; formatted_address: string }>, status: string) => void
    ): void;
  };
}

interface GoogleIdentity {
  initialize: (options: {
    client_id: string;
    callback: (response: { credential: string }) => void;
    use_one_tap: boolean;
  }) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleIdentity }; maps?: GoogleMapsApi };
    __physioConnectMapsReady?: () => void;
  }
}

const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim();

export function hasGoogleMapsKey(): boolean {
  return Boolean(apiKey);
}

let loadPromise: Promise<GoogleMapsApi | null> | null = null;

export function loadGoogleMaps(): Promise<GoogleMapsApi | null> {
  if (!apiKey) return Promise.resolve(null);
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<GoogleMapsApi | null>((resolve) => {
    const timeout = window.setTimeout(() => resolve(null), 15000);
    const finish = (maps: GoogleMapsApi | null) => {
      window.clearTimeout(timeout);
      resolve(maps);
    };

    window.__physioConnectMapsReady = () => {
      const maps = window.google?.maps ?? null;
      if (!maps?.Geocoder) {
        finish(null);
        return;
      }
      new maps.Geocoder().geocode({ address: 'Bengaluru', region: 'IN' }, (_results, status) => {
        finish(status === 'OK' || status === 'ZERO_RESULTS' ? maps : null);
      });
    };

    const script = document.createElement('script');
    script.id = 'google-maps-js-api';
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places&callback=__physioConnectMapsReady&v=weekly`;
    script.onerror = () => finish(null);
    document.head.appendChild(script);
  });

  return loadPromise;
}
