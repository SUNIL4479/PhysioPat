export interface GeoPoint {
  lat: number;
  lng: number;
  label: string;
  city: string;
  state: string;
}

const LOCALITY_GAZETTEER: Array<{ keywords: string[]; point: GeoPoint }> = [
  {
    keywords: ['indiranagar', '560038', 'hal 2nd stage', 'domlur'],
    point: { lat: 12.9784, lng: 77.6408, label: 'Indiranagar, Bengaluru', city: 'Bengaluru', state: 'Karnataka' },
  },
  {
    keywords: ['koramangala', '560034', '560095', 'ejipura'],
    point: { lat: 12.9352, lng: 77.6245, label: 'Koramangala, Bengaluru', city: 'Bengaluru', state: 'Karnataka' },
  },
  {
    keywords: ['jayanagar', '560011', '560041', 'jp nagar'],
    point: { lat: 12.925, lng: 77.5938, label: 'Jayanagar, Bengaluru', city: 'Bengaluru', state: 'Karnataka' },
  },
  {
    keywords: ['whitefield', '560066', 'itpl', 'brookefield'],
    point: { lat: 12.9698, lng: 77.75, label: 'Whitefield, Bengaluru', city: 'Bengaluru', state: 'Karnataka' },
  },
  {
    keywords: ['hsr', 'hsr layout', '560102'],
    point: { lat: 12.9121, lng: 77.6446, label: 'HSR Layout, Bengaluru', city: 'Bengaluru', state: 'Karnataka' },
  },
  {
    keywords: ['malleshwaram', '560003', 'sadashivanagar'],
    point: { lat: 13.0031, lng: 77.5643, label: 'Malleshwaram, Bengaluru', city: 'Bengaluru', state: 'Karnataka' },
  },
  {
    keywords: ['bengaluru', 'bangalore', '560001', 'mg road'],
    point: { lat: 12.9716, lng: 77.5946, label: 'Bengaluru Central', city: 'Bengaluru', state: 'Karnataka' },
  },
  {
    keywords: ['bandra', '400050', 'pali hill', 'khar'],
    point: { lat: 19.0596, lng: 72.8295, label: 'Bandra West, Mumbai', city: 'Mumbai', state: 'Maharashtra' },
  },
  {
    keywords: ['andheri', '400053', '400058', 'juhu'],
    point: { lat: 19.1136, lng: 72.8697, label: 'Andheri, Mumbai', city: 'Mumbai', state: 'Maharashtra' },
  },
  {
    keywords: ['powai', '400076'],
    point: { lat: 19.1176, lng: 72.906, label: 'Powai, Mumbai', city: 'Mumbai', state: 'Maharashtra' },
  },
  {
    keywords: ['mumbai', '400001', 'dadar', 'worli'],
    point: { lat: 19.0176, lng: 72.8562, label: 'Mumbai', city: 'Mumbai', state: 'Maharashtra' },
  },
  {
    keywords: ['saket', '110017', 'malviya nagar', 'hauz khas'],
    point: { lat: 28.5245, lng: 77.2066, label: 'Saket, New Delhi', city: 'New Delhi', state: 'Delhi' },
  },
  {
    keywords: ['vasant kunj', '110070', 'vasant vihar'],
    point: { lat: 28.5293, lng: 77.1525, label: 'Vasant Kunj, New Delhi', city: 'New Delhi', state: 'Delhi' },
  },
  {
    keywords: ['delhi', 'new delhi', '110001', 'connaught'],
    point: { lat: 28.6139, lng: 77.209, label: 'New Delhi', city: 'New Delhi', state: 'Delhi' },
  },
  {
    keywords: ['banjara hills', '500034', 'jubilee hills', 'hyderabad'],
    point: { lat: 17.4156, lng: 78.4347, label: 'Banjara Hills, Hyderabad', city: 'Hyderabad', state: 'Telangana' },
  },
  {
    keywords: ['koregaon park', '411001', 'pune', 'kalyani nagar'],
    point: { lat: 18.5362, lng: 73.894, label: 'Koregaon Park, Pune', city: 'Pune', state: 'Maharashtra' },
  },
  {
    keywords: ['adyar', '600020', 'chennai', 'besant nagar'],
    point: { lat: 13.0012, lng: 80.2565, label: 'Adyar, Chennai', city: 'Chennai', state: 'Tamil Nadu' },
  },
];

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function getBoundingBox(lat: number, lng: number, radiusKm: number) {
  const latDelta = radiusKm / 111.32;
  const lngDelta = radiusKm / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}

export function geocodeLocality(query: string): GeoPoint | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  for (const entry of LOCALITY_GAZETTEER) {
    if (entry.keywords.some((kw) => q.includes(kw) || kw.includes(q))) {
      return entry.point;
    }
  }
  return null;
}

export function listPresetLocalities(): GeoPoint[] {
  return [
    LOCALITY_GAZETTEER[0].point,
    LOCALITY_GAZETTEER[1].point,
    LOCALITY_GAZETTEER[2].point,
    LOCALITY_GAZETTEER[7].point,
    LOCALITY_GAZETTEER[11].point,
    LOCALITY_GAZETTEER[14].point,
    LOCALITY_GAZETTEER[15].point,
    LOCALITY_GAZETTEER[16].point,
  ];
}
