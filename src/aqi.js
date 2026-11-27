// Air quality maths. India's National AQI (CPCB) is the scale shown to users.
// WAQI reports US EPA AQI, so readings are converted through PM2.5 concentration.

/** CPCB PM2.5 (24-hour, µg/m³) breakpoints: [concLow, concHigh, aqiLow, aqiHigh]. */
export const CPCB_PM25 = [
  [0, 30, 0, 50],
  [31, 60, 51, 100],
  [61, 90, 101, 200],
  [91, 120, 201, 300],
  [121, 250, 301, 400],
  [251, 380, 401, 500],
];

/** US EPA PM2.5 breakpoints (2024 revision). */
export const EPA_PM25 = [
  [0, 9.0, 0, 50],
  [9.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 125.4, 151, 200],
  [125.5, 225.4, 201, 300],
  [225.5, 325.4, 301, 500],
];

export const CATEGORIES = [
  { max: 50, key: 'good', name: 'Good', color: '#2E9E5B' },
  { max: 100, key: 'satisfactory', name: 'Satisfactory', color: '#7DB83A' },
  { max: 200, key: 'moderate', name: 'Moderate', color: '#D9B526' },
  { max: 300, key: 'poor', name: 'Poor', color: '#EE8A1F' },
  { max: 400, key: 'very-poor', name: 'Very poor', color: '#DD3E2A' },
  { max: 500, key: 'severe', name: 'Severe', color: '#8E1B3A' },
];

/** India's 24-hour PM2.5 standard (NAAQS), µg/m³. */
export const NAAQS_PM25_24H = 60;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function interpolate(value, table, fromIdx, toIdx) {
  const lastRow = table[table.length - 1];
  const v = clamp(value, table[0][fromIdx], lastRow[fromIdx + 1]);
  // Gaps between rows (e.g. 30 to 31) belong to the upper row.
  const row = table.find((r) => v <= r[fromIdx + 1]) ?? lastRow;
  const [a, b] = [row[fromIdx], row[fromIdx + 1]];
  const [c, d] = [row[toIdx], row[toIdx + 1]];
  if (b === a) return c;
  return c + ((Math.max(v, a) - a) * (d - c)) / (b - a);
}

/** PM2.5 concentration to CPCB AQI (0 to 500, integer). */
export function cpcbFromPm25(pm25) {
  if (!isNum(pm25) || pm25 < 0) throw new RangeError('pm25 must be a non-negative number');
  return Math.round(interpolate(pm25, CPCB_PM25, 0, 2));
}

/** CPCB AQI to an approximate PM2.5 concentration (µg/m³). */
export function pm25FromCpcb(aqi) {
  if (!isNum(aqi) || aqi < 0) throw new RangeError('aqi must be a non-negative number');
  return Math.round(interpolate(aqi, CPCB_PM25, 2, 0));
}

/** US EPA PM2.5 sub-index to concentration (µg/m³), one decimal. */
export function pm25FromUsAqi(usAqi) {
  if (!isNum(usAqi) || usAqi < 0) throw new RangeError('usAqi must be a non-negative number');
  return Math.round(interpolate(usAqi, EPA_PM25, 2, 0) * 10) / 10;
}

export function categoryOf(aqi) {
  const v = clamp(Math.round(isNum(aqi) ? aqi : 0), 0, 500);
  return CATEGORIES.find((c) => v <= c.max) ?? CATEGORIES[CATEGORIES.length - 1];
}

/**
 * Typical winter diurnal shape for north Indian cities, 6 am to 10 pm.
 * Smog is trapped by the night inversion and thins in the afternoon when the
 * mixing layer is deepest. Used only to estimate hours; labelled as an estimate.
 */
export const DIURNAL = [1.12, 1.15, 1.12, 1.02, 0.9, 0.8, 0.72, 0.64, 0.6, 0.62, 0.7, 0.82, 0.95, 1.04, 1.1, 1.15, 1.18];
export const FIRST_HOUR = 6;

/** Estimated hourly CPCB AQI from a daily average. */
export function hourlyEstimate(dailyAqi) {
  if (!isNum(dailyAqi)) throw new RangeError('dailyAqi must be a number');
  return DIURNAL.map((f, i) => ({ hour: FIRST_HOUR + i, aqi: clamp(Math.round(dailyAqi * f), 0, 500) }));
}

/** Lowest-AQI run of `length` consecutive hours. */
export function bestWindow(hours, length = 3) {
  if (!Array.isArray(hours) || hours.length < length || length < 1) return null;
  let best = 0;
  let bestSum = Infinity;
  for (let i = 0; i + length <= hours.length; i++) {
    let sum = 0;
    for (let j = i; j < i + length; j++) sum += hours[j].aqi;
    if (sum < bestSum) { bestSum = sum; best = i; }
  }
  return {
    start: hours[best].hour,
    end: hours[best].hour + length,
    avgAqi: Math.round(bestSum / length),
    label: `${formatHour(hours[best].hour)} to ${formatHour(hours[best].hour + length)}`,
  };
}

export function formatHour(h) {
  const hh = ((h % 24) + 24) % 24;
  return `${hh % 12 || 12} ${hh < 12 ? 'am' : 'pm'}`;
}

/** Tailpipe CO2 factors, kg per vehicle-km (approximate Indian averages). */
export const EMISSION_FACTORS = {
  petrolCar: 0.14,
  dieselCar: 0.16,
  twoWheeler: 0.05,
};

/** CO2 avoided by swapping private trips for metro, bus, walking or a shared ride. */
export function co2Avoided({ trips, kmPerTrip, vehicle = 'petrolCar', sharedWith = 1 }) {
  const ef = EMISSION_FACTORS[vehicle];
  if (ef === undefined) throw new RangeError(`unknown vehicle: ${vehicle}`);
  if (![trips, kmPerTrip, sharedWith].every((v) => isNum(v) && v >= 0)) throw new RangeError('trips, kmPerTrip and sharedWith must be non-negative numbers');
  const share = sharedWith > 1 ? 1 - 1 / sharedWith : 1;
  return Math.round(trips * kmPerTrip * ef * share * 10) / 10;
}

/** Percent drop in hours spent in bad air (AQI > 200). */
export function exposureDrop(before, after) {
  if (!isNum(before) || !isNum(after) || before < 0 || after < 0) throw new RangeError('hours must be non-negative numbers');
  if (before === 0) return 0;
  return Math.round((1 - after / before) * 100);
}
