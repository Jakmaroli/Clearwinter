import test from 'node:test';
import assert from 'node:assert/strict';
import { getAir, clearAirCache, isFresh } from '../src/air.js';

const feed = (name, pm25, iso = new Date().toISOString()) => ({ status: 'ok', data: { aqi: pm25, city: { name }, iaqi: { pm25: { v: pm25 } }, time: { iso }, dominentpol: 'pm25' } });

/** Fake WAQI: records requested paths and answers from a route table. */
function fakeWaqi(routes) {
  const calls = [];
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname + new URL(url).search.replace(/[?&]token=[^&]*/, '');
    calls.push(path);
    const hit = Object.entries(routes).find(([p]) => path.startsWith(p));
    return new Response(JSON.stringify(hit ? hit[1] : { status: 'error', data: 'Unknown station' }), { status: 200 });
  };
  return { calls, fetchImpl };
}

test('old city names are mapped before asking WAQI', async () => {
  clearAirCache();
  const { calls, fetchImpl } = fakeWaqi({ '/feed/mysuru/': feed('Hebbal, Mysuru, India', 85) });
  const r = await getAir({ city: 'Mysore' }, { token: 't', fetchImpl });
  assert.equal(r.source, 'waqi');
  assert.equal(calls[0], '/feed/mysuru/');
});

test('unknown city feed falls back to station search and skips dead stations', async () => {
  clearAirCache();
  const { calls, fetchImpl } = fakeWaqi({
    '/search/': { status: 'ok', data: [{ uid: 1, aqi: '-', station: { name: 'Old, Somewhere, India' } }, { uid: 2, aqi: '94', station: { name: 'BTM, Somewhere, India' } }] },
    '/feed/@2/': feed('BTM, Somewhere, India', 94),
  });
  const r = await getAir({ city: 'Somewhere' }, { token: 't', fetchImpl });
  assert.equal(r.source, 'waqi');
  assert.equal(r.station, 'BTM, Somewhere, India');
  assert.deepEqual(calls, ['/feed/Somewhere/', '/search/?keyword=Somewhere', '/feed/@2/']);
});

test('search ignores stations that only contain the city name inside another word', async () => {
  clearAirCache();
  const { calls, fetchImpl } = fakeWaqi({
    '/search/': { status: 'ok', data: [
      { uid: 3, aqi: '28', station: { name: 'Karl Punzer-Straße 1, Austria' } },
      { uid: 4, aqi: '150', station: { name: 'Karve Road, Pune, India' } },
    ] },
    '/feed/@4/': feed('Karve Road, Pune, India', 150),
  });
  const r = await getAir({ city: 'Pune' }, { token: 't', fetchImpl });
  assert.equal(r.station, 'Karve Road, Pune, India');
  assert.ok(!calls.includes('/feed/@3/'));
});

test('an old city name also matches stations listed under the old name', async () => {
  clearAirCache();
  const { fetchImpl } = fakeWaqi({
    '/search/': { status: 'ok', data: [{ uid: 5, aqi: '90', station: { name: 'BTM, Bangalore, India' } }] },
    '/feed/@5/': feed('BTM, Bangalore, India', 90),
  });
  const r = await getAir({ city: 'Bengaluru' }, { token: 't', fetchImpl });
  assert.equal(r.station, 'BTM, Bangalore, India');
});

test('a dead station (years-old reading) is not shown as live air', async () => {
  clearAirCache();
  const { calls, fetchImpl } = fakeWaqi({
    '/feed/Pune/': feed('Shivajinagar, Pune', 300, '2021-11-15T06:00:00+05:30'),
    '/search/': { status: 'ok', data: [{ uid: 7, aqi: '120', station: { name: 'Live station, Pune' } }] },
    '/feed/@7/': feed('Live station, Pune', 120),
  });
  const r = await getAir({ city: 'Pune' }, { token: 't', fetchImpl });
  assert.equal(r.station, 'Live station, Pune');
  assert.deepEqual(calls, ['/feed/Pune/', '/search/?keyword=Pune', '/feed/@7/']);
});

test('isFresh rejects old, malformed and failed feeds', () => {
  const now = Date.parse('2026-11-27T16:00:00Z');
  assert.equal(isFresh(feed('x', 50, '2026-11-27T14:00:00Z'), now), true);
  assert.equal(isFresh(feed('x', 50, '2026-11-27T08:00:00Z'), now), true);
  assert.equal(isFresh(feed('x', 50, '2026-11-26T10:00:00Z'), now), false);
  assert.equal(isFresh(feed('x', 50, 'not a date'), now), false);
  assert.equal(isFresh({ status: 'error', data: 'Unknown station' }, now), false);
});

test('no live station anywhere gives labelled demo data', async () => {
  clearAirCache();
  const { fetchImpl } = fakeWaqi({ '/search/': { status: 'ok', data: [] } });
  const r = await getAir({ city: 'Nowhere' }, { token: 't', fetchImpl });
  assert.equal(r.source, 'demo');
  assert.match(r.note, /demo data/);
});
