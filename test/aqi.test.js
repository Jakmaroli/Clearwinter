import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpcbFromPm25, pm25FromCpcb, pm25FromUsAqi, categoryOf, hourlyEstimate, bestWindow, formatHour, co2Avoided, exposureDrop } from '../src/aqi.js';

test('CPCB AQI from PM2.5 matches breakpoints', () => {
  assert.equal(cpcbFromPm25(0), 0);
  assert.equal(cpcbFromPm25(30), 50);
  assert.equal(cpcbFromPm25(60), 100);
  assert.equal(cpcbFromPm25(90), 200);
  assert.equal(cpcbFromPm25(120), 300);
  assert.equal(cpcbFromPm25(250), 400);
  assert.equal(cpcbFromPm25(1000), 500, 'clamps above the scale');
});

test('PM2.5 from CPCB AQI round-trips', () => {
  for (const pm of [12, 45, 75, 105, 180, 300]) {
    assert.ok(Math.abs(pm25FromCpcb(cpcbFromPm25(pm)) - pm) <= 1, `round trip for ${pm}`);
  }
});

test('US AQI converts to concentration with the 2024 EPA table', () => {
  assert.equal(pm25FromUsAqi(50), 9);
  assert.equal(pm25FromUsAqi(100), 35.4);
  assert.equal(pm25FromUsAqi(200), 125.4);
  // A typical Delhi winter US AQI of 300 is about 225 µg/m³, which is "Very poor" in India.
  assert.equal(categoryOf(cpcbFromPm25(pm25FromUsAqi(300))).name, 'Very poor');
});

test('rejects invalid input', () => {
  assert.throws(() => cpcbFromPm25(-1), RangeError);
  assert.throws(() => cpcbFromPm25(Number.NaN), RangeError);
  assert.throws(() => pm25FromUsAqi('80'), RangeError);
});

test('categories cover the whole scale', () => {
  assert.equal(categoryOf(0).name, 'Good');
  assert.equal(categoryOf(51).name, 'Satisfactory');
  assert.equal(categoryOf(200).name, 'Moderate');
  assert.equal(categoryOf(201).name, 'Poor');
  assert.equal(categoryOf(342).name, 'Very poor');
  assert.equal(categoryOf(999).name, 'Severe');
});

test('cleanest window is mid-afternoon on a winter profile', () => {
  const hours = hourlyEstimate(300);
  assert.equal(hours.length, 17);
  assert.equal(hours[0].hour, 6);
  const w = bestWindow(hours);
  assert.equal(w.label, '1 pm to 4 pm');
  assert.ok(w.avgAqi < 300);
  assert.equal(bestWindow([], 3), null);
});

test('formatHour handles noon and midnight', () => {
  assert.equal(formatHour(0), '12 am');
  assert.equal(formatHour(12), '12 pm');
  assert.equal(formatHour(15), '3 pm');
});

test('CO2 avoided and exposure drop', () => {
  assert.equal(co2Avoided({ trips: 7, kmPerTrip: 10 }), 9.8);
  assert.equal(co2Avoided({ trips: 10, kmPerTrip: 5, vehicle: 'petrolCar', sharedWith: 2 }), 3.5);
  assert.throws(() => co2Avoided({ trips: 1, kmPerTrip: 1, vehicle: 'rocket' }), RangeError);
  assert.equal(exposureDrop(11, 6.5), 41);
  assert.equal(exposureDrop(0, 3), 0);
});
