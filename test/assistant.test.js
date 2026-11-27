import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPlan, fallbackPlan, fallbackAnswer } from '../src/assistant.js';
import { fromWaqi } from '../src/air.js';
import { parseFamily } from '../src/validate.js';

const family = parseFamily({ family: { kidsAges: [9], commute: 'car', hasPurifier: true, sensitive: true } });
const air = { aqi: 342, station: 'Test', best: { label: '1 pm to 4 pm', start: 13 } };

test('fallback plan reacts to the AQI and the family', () => {
  const bad = fallbackPlan(air, family);
  assert.match(bad.headline, /Very poor/);
  assert.match(bad.outdoor, /sensitive lungs/);
  assert.ok(bad.routines.some((r) => r.effect === 'emissions'));
  assert.ok(bad.routines.some((r) => r.effect === 'exposure'));
  assert.deepEqual(bad.routines.map((r) => r.time), [...bad.routines.map((r) => r.time)].sort());
  const good = fallbackPlan({ ...air, aqi: 40 }, family);
  assert.match(good.outdoor, /good day/i);
  assert.doesNotThrow(() => cleanPlan(bad));
});

test('cleanPlan rejects incomplete or malformed model output', () => {
  assert.throws(() => cleanPlan(null));
  assert.throws(() => cleanPlan({ headline: 'x', routines: [], indoor: [] }));
  const p = cleanPlan({
    headline: 'h', outdoor: 'o', why: 'w',
    routines: [{ time: '7:15', title: 'a', detail: 'd', effect: 'emissions' }, { time: '99:00', title: 'bad' }, { time: '13:30', title: 'b', effect: 'odd' }, { time: '22:00', title: 'c' }],
    indoor: [{ title: 'x', impact: 'huge' }, { title: 'y', cost: '₹0', impact: 'high' }],
  });
  assert.equal(p.routines.length, 3);
  assert.equal(p.routines[0].time, '07:15');
  assert.equal(p.routines[1].effect, 'exposure');
  assert.equal(p.indoor[0].impact, 'medium');
});

test('fallback answers are grounded in the reading', () => {
  assert.match(fallbackAnswer('Can my son play outside?', air), /AQI 342/);
  assert.match(fallbackAnswer('Can my son play outside?', { ...air, aqi: 450 }), /Not today/);
  assert.match(fallbackAnswer('Which purifier?', air), /CADR/);
});

test('WAQI payload is converted to the CPCB scale', () => {
  const r = fromWaqi({
    status: 'ok',
    data: { aqi: 300, dominentpol: 'pm25', iaqi: { pm25: { v: 300 } }, city: { name: 'Anand Vihar, Delhi' }, time: { iso: '2026-11-27T18:00:00+05:30' },
      forecast: { daily: { pm25: [{ day: '2026-11-28', avg: 250 }] } } },
  }, '2026-11-27');
  assert.equal(r.source, 'waqi');
  assert.equal(r.pm25, 225.4);
  assert.equal(r.category.name, 'Very poor');
  assert.equal(r.daily.length, 2);
  assert.equal(r.tomorrow.best.label, '1 pm to 4 pm');
  assert.throws(() => fromWaqi({ status: 'error', data: 'Unknown station' }));
});
