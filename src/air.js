// Live air readings from the World Air Quality Index (WAQI) API, which carries
// CPCB station data for Indian cities. Falls back to clearly labelled demo data.
import { categoryOf, cpcbFromPm25, pm25FromUsAqi, hourlyEstimate, bestWindow, NAAQS_PM25_24H } from './aqi.js';

const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

/** Demo readings, used when no WAQI token is configured or the API fails. */
const DEMO = {
  delhi: 342, 'new delhi': 342, noida: 318, gurugram: 296, ghaziabad: 355, lucknow: 248,
  kanpur: 262, patna: 231, kolkata: 168, mumbai: 142, pune: 118, hyderabad: 104,
  bengaluru: 64, chennai: 72, mysuru: 48, mangaluru: 52,
};

function demoReading(loc) {
  const name = loc.city ? loc.city : `${loc.lat}, ${loc.lon}`;
  const key = name.toLowerCase();
  const aqi = DEMO[key] ?? 180 + ([...key].reduce((s, c) => s + c.charCodeAt(0), 0) % 140);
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

export async function getAir(loc, { token = process.env.WAQI_TOKEN, fetchImpl = fetch } = {}) {
  const key = loc.city ? `c:${loc.city.toLowerCase()}` : `g:${loc.lat};${loc.lon}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value;
  if (!token) {
    value = demoReading(loc);
  } else {
    const where = loc.city ? encodeURIComponent(loc.city) : `geo:${loc.lat};${loc.lon}`;
    const url = `https://api.waqi.info/feed/${where}/?token=${encodeURIComponent(token)}`;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`WAQI HTTP ${res.status}`);
      value = fromWaqi(await res.json());
    } catch (err) {
      console.warn(`[air] falling back to demo data: ${err.message}`);
      value = { ...demoReading(loc), note: 'Live data unavailable, showing demo data.' };
    }
  }
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return value;
}

export function clearAirCache() { cache.clear(); }
