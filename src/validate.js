// Request validation. Everything from the browser is untrusted.

const CITY_RE = /^[\p{L}\p{M} .,'()-]{2,60}$/u;

export class ValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; this.status = 400; }
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bool = (v) => v === true;
const int = (v, lo, hi, dflt) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : dflt;
};

export function parseLocation(query) {
  const city = str(query.city, 60);
  if (query.lat !== undefined || query.lon !== undefined) {
    const lat = Number(query.lat);
    const lon = Number(query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new ValidationError('lat and lon must be valid coordinates');
    }
    return { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4 };
  }
  if (!city) throw new ValidationError('city is required');
  if (!CITY_RE.test(city)) throw new ValidationError('city has unsupported characters');
  return { city };
}

const COMMUTES = ['car', 'two-wheeler', 'metro', 'bus', 'auto', 'walk'];

export function parseFamily(body = {}) {
  const f = body.family ?? {};
  const kids = Array.isArray(f.kidsAges) ? f.kidsAges.slice(0, 6).map((a) => int(a, 0, 17, null)).filter((a) => a !== null) : [];
  return {
    city: str(f.city, 60) || 'Delhi',
    adults: int(f.adults, 1, 10, 2),
    kidsAges: kids,
    elders: int(f.elders, 0, 6, 0),
    sensitive: bool(f.sensitive),
    schoolRun: /^([01]\d|2[0-3]):[0-5]\d$/.test(f.schoolRun ?? '') ? f.schoolRun : '07:30',
    commute: COMMUTES.includes(f.commute) ? f.commute : 'car',
    hasPurifier: bool(f.hasPurifier),
    notes: str(f.notes, 280),
  };
}

export function parseAir(body = {}) {
  const a = body.air ?? {};
  const aqi = Number(a.aqi);
  if (!Number.isFinite(aqi) || aqi < 0 || aqi > 500) throw new ValidationError('air.aqi must be between 0 and 500');
  return {
    aqi: Math.round(aqi),
    station: str(a.station, 120),
    dominant: str(a.dominant, 20) || 'pm25',
  };
}

export function parseChat(body = {}) {
  const raw = Array.isArray(body.messages) ? body.messages.slice(-10) : [];
  const messages = raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .map((m) => ({ role: m.role, text: str(m.text, 1000) }))
    .filter((m) => m.text);
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    throw new ValidationError('the last message must be from the user');
  }
  return messages;
}
