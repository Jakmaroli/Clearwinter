// Live air readings from the World Air Quality Index (WAQI) API, which carries
// CPCB station data for Indian cities. A place with no real reading gets a 404,
// never an invented number. Labelled demo data covers a fixed list of cities
// when no token is set or WAQI itself is down.
import { categoryOf, cpcbFromPm25, pm25FromUsAqi, hourlyEstimate, bestWindow, NAAQS_PM25_24H } from './aqi.js';

const CACHE_MS = 10 * 60 * 1000;
const MISS_CACHE_MS = 2 * 60 * 1000;
const cache = new Map();

/** An air lookup that failed in a way the user should see (404 not found, 503 unavailable). */
export class AirError extends Error {
  constructor(status, message) { super(message); this.name = 'AirError'; this.status = status; }
}

/** Demo readings, used when no WAQI token is configured or the API is down. */
const DEMO = {
  delhi: 342, 'new delhi': 342, noida: 318, gurugram: 296, ghaziabad: 355, lucknow: 248,
  kanpur: 262, patna: 231, kolkata: 168, mumbai: 142, pune: 118, hyderabad: 104,
  bengaluru: 64, chennai: 72, mysuru: 48, mangaluru: 52,
};

/** Labelled demo reading for a city on the demo list, or null for anywhere else. */
function demoReading(loc) {
  if (!loc.city) return null;
  const name = loc.city;
  const key = name.toLowerCase();
  const aqi = DEMO[ALIASES[key] ?? key];
  if (aqi === undefined) return null;
  const tomorrow = Math.min(500, Math.round(aqi * 1.04));
  return shape({
    source: 'demo',
    station: `${name} (demo data)`,
    updatedAt: new Date().toISOString(),
    pm25: null,
    aqi,
    dominant: 'pm25',
    daily: [
      { day: 'today', aqi },
      { day: 'tomorrow', aqi: tomorrow },
    ],
  });
}

function shape(r) {
  const cat = categoryOf(r.aqi);
  const pm25 = r.pm25 ?? null;
  const tomorrow = r.daily.find((d) => d.day === 'tomorrow')?.aqi ?? r.aqi;
  const hours = hourlyEstimate(tomorrow);
  return {
    ...r,
    category: { key: cat.key, name: cat.name, color: cat.color },
    pm25,
    pm25VsLimit: pm25 === null ? null : Math.round((pm25 / NAAQS_PM25_24H) * 10) / 10,
    tomorrow: { hours, best: bestWindow(hours), estimated: true },
  };
}

/** Convert a WAQI feed payload to the app's reading. Exported for tests. */
export function fromWaqi(payload, todayIso = new Date().toISOString().slice(0, 10)) {
  if (!payload || payload.status !== 'ok' || !payload.data) throw new Error('WAQI returned no data');
  const d = payload.data;
  const usPm = d.iaqi?.pm25?.v;
  let pm25 = null;
  let aqi;
  if (typeof usPm === 'number') {
    pm25 = pm25FromUsAqi(usPm);
    aqi = cpcbFromPm25(pm25);
  } else if (typeof d.aqi === 'number') {
    aqi = cpcbFromPm25(pm25FromUsAqi(d.aqi));
  } else {
    throw new Error('WAQI reading has no AQI');
  }
  const daily = [{ day: 'today', aqi }];
  const fc = Array.isArray(d.forecast?.daily?.pm25) ? d.forecast.daily.pm25 : [];
  const tomorrowIso = new Date(Date.parse(todayIso) + 864e5).toISOString().slice(0, 10);
  const t = fc.find((x) => x.day === tomorrowIso);
  if (t && typeof t.avg === 'number') daily.push({ day: 'tomorrow', aqi: cpcbFromPm25(pm25FromUsAqi(t.avg)) });
  return shape({
    source: 'waqi',
    station: String(d.city?.name ?? 'Nearest station').slice(0, 120),
    updatedAt: d.time?.iso ?? new Date().toISOString(),
    pm25,
    aqi,
    dominant: String(d.dominentpol ?? 'pm25').slice(0, 20),
    daily,
  });
}

/** Older or English city names that WAQI only knows by their current name. */
const ALIASES = {
  mysore: 'mysuru', bangalore: 'bengaluru', mangalore: 'mangaluru', bombay: 'mumbai', calcutta: 'kolkata',
  madras: 'chennai', gurgaon: 'gurugram', poona: 'pune', trivandrum: 'thiruvananthapuram', cochin: 'kochi',
  baroda: 'vadodara', benares: 'varanasi', allahabad: 'prayagraj', belgaum: 'belagavi', hubli: 'hubballi',
};

async function waqiJson(path, token, fetchImpl) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetchImpl(`https://api.waqi.info/${path}${sep}token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`WAQI HTTP ${res.status}`);
  return res.json();
}

/**
 * Live reading for a city or coordinates. A city goes to WAQI's city feed first;
 * if WAQI has no feed by that name, its station search is used and the first
 * station with a current numeric AQI wins (search also lists long-dead stations).
 */
async function liveReading(loc, token, fetchImpl, now = Date.now()) {
  if (!loc.city) {
    // WAQI returns the nearest station however far away it is (mid-ocean gives a
    // Kerala station 2,000 km off), so only accept one close enough to be your air.
    const geo = await waqiJson(`feed/geo:${loc.lat};${loc.lon}/`, token, fetchImpl);
    const at = geo?.data?.city?.geo;
    const far = Array.isArray(at) && distanceKm(loc.lat, loc.lon, Number(at[0]), Number(at[1])) > MAX_STATION_KM;
    if (geo?.status !== 'ok' || far) throw new AirError(404, `No air quality station within ${MAX_STATION_KM} km of this location. Search for the nearest city instead.`);
    if (!isFresh(geo, now)) throw new AirError(404, 'The station nearest to you has no recent reading. Search for the nearest city instead.');
    return fromWaqi(geo);
  }
  const name = ALIASES[loc.city.toLowerCase()] ?? loc.city;
  const direct = await waqiJson(`feed/${encodeURIComponent(name)}/`, token, fetchImpl);
  if (isFresh(direct, now)) return fromWaqi(direct);
  const knownButStale = direct?.status === 'ok';
  const found = await waqiJson(`search/?keyword=${encodeURIComponent(name)}`, token, fetchImpl);
  // Search is a loose text match ("Pune" also finds "Karl Punzer-Straße, Austria"),
  // so keep only stations whose name has the city, or another name for it, as a word.
  const names = new Set([loc.city.toLowerCase(), name.toLowerCase()]);
  for (const [old, current] of Object.entries(ALIASES)) if (names.has(current)) names.add(old);
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cityRe = new RegExp(`(^|[^\\p{L}])(${[...names].map(escape).join('|')})([^\\p{L}]|$)`, 'iu');
  const candidates = (Array.isArray(found?.data) ? found.data : [])
    .filter((s) => Number.isFinite(Number(s?.aqi)) && Number.isInteger(s?.uid) && cityRe.test(String(s?.station?.name ?? '')))
    .slice(0, 3);
  for (const s of candidates) {
    const feed = await waqiJson(`feed/@${s.uid}/`, token, fetchImpl);
    if (isFresh(feed, now)) return fromWaqi(feed);
  }
  if (knownButStale || candidates.length) {
    throw new AirError(404, `No station in ${loc.city} is reporting right now. Try a nearby city.`);
  }
  throw new AirError(404, `We couldn't find an air quality station for "${loc.city}". Check the spelling, or try the nearest big city.`);
}

/** Furthest a station can be from the user's coordinates and still count as their air. */
const MAX_STATION_KM = 50;

/** Great-circle distance in km. */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/** Readings older than this are a dead or stalled station, not today's air. */
// Indian stations on WAQI often lag by several hours, so allow a day.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** True when a WAQI feed is ok and its reading is recent. Exported for tests. */
export function isFresh(payload, now = Date.now()) {
  if (payload?.status !== 'ok' || !payload.data) return false;
  const t = Date.parse(payload.data.time?.iso ?? '');
  return Number.isFinite(t) && now - t <= MAX_AGE_MS && t - now <= MAX_AGE_MS;
}

export async function getAir(loc, { token = process.env.WAQI_TOKEN, fetchImpl = fetch } = {}) {
  const key = loc.city ? `c:${loc.city.toLowerCase()}` : `g:${loc.lat};${loc.lon}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.error ? MISS_CACHE_MS : CACHE_MS)) {
    if (hit.error) throw hit.error;
    return hit.value;
  }
  const remember = (entry) => {
    cache.set(key, { at: Date.now(), ...entry });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
  };
  let value;
  if (!token) {
    value = demoReading(loc);
    if (!value) {
      throw new AirError(404, loc.city
        ? `No demo data for "${loc.city}". Demo mode covers ${Object.keys(DEMO).filter((c) => c !== 'new delhi').map((c) => c[0].toUpperCase() + c.slice(1)).join(', ')}.`
        : 'Finding air by location needs live data. Type your city instead.');
    }
  } else {
    try {
      value = await liveReading(loc, token, fetchImpl);
    } catch (err) {
      if (err instanceof AirError) {
        // A real "nothing here" answer from WAQI. Remember it briefly so repeated
        // searches for the same place don't each cost three upstream calls.
        remember({ error: err });
        throw err;
      }
      // WAQI itself is down or slow: a known city gets labelled demo data, anywhere else a 503.
      console.warn(`[air] WAQI unavailable: ${err.message}`);
      const demo = demoReading(loc);
      if (!demo) throw new AirError(503, 'Live air data is unavailable right now. Please try again in a minute.');
      value = { ...demo, note: 'Live data unavailable, showing demo data.' };
    }
  }
  remember({ value });
  return value;
}

export function clearAirCache() { cache.clear(); }
