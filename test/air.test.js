import test from 'node:test';
import assert from 'node:assert/strict';
import { getAir, clearAirCache, isFresh, AirError, distanceKm } from '../src/air.js';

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

test('a made-up place is a 404, never an invented reading', async () => {
  clearAirCache();
  const { fetchImpl } = fakeWaqi({ '/search/': { status: 'ok', data: [] } });
  await assert.rejects(getAir({ city: 'asdfgh' }, { token: 't', fetchImpl }), (e) => e instanceof AirError && e.status === 404 && /couldn't find/.test(e.message));
});

test('a real city with only dead stations is a 404 that says so', async () => {
  clearAirCache();
  const { fetchImpl } = fakeWaqi({
    '/feed/Pune/': feed('Shivajinagar, Pune', 300, '2021-11-15T06:00:00+05:30'),
    '/search/': { status: 'ok', data: [] },
  });
  await assert.rejects(getAir({ city: 'Pune' }, { token: 't', fetchImpl }), (e) => e.status === 404 && /reporting right now/.test(e.message));
});

test('the same unknown place is not looked up again straight away', async () => {
  clearAirCache();
  const { calls, fetchImpl } = fakeWaqi({ '/search/': { status: 'ok', data: [] } });
  await assert.rejects(getAir({ city: 'qwerty' }, { token: 't', fetchImpl }));
  const n = calls.length;
  await assert.rejects(getAir({ city: 'qwerty' }, { token: 't', fetchImpl }), (e) => e.status === 404);
  assert.equal(calls.length, n);
});

test('coordinates far from any station are a 404', async () => {
  clearAirCache();
  // Mid Indian Ocean: WAQI answers with a Kerala station about 2,000 km away.
  const far = feed('Plammoodu, Thiruvananthapuram, India', 60);
  far.data.city.geo = [8.51, 76.94];
  const { fetchImpl } = fakeWaqi({ '/feed/geo:': far });
  await assert.rejects(getAir({ lat: -10, lon: 75 }, { token: 't', fetchImpl }), (e) => e.status === 404 && /within 50 km/.test(e.message));
});

test('coordinates near a station return its reading', async () => {
  clearAirCache();
  const near = feed('Collectorate, Jodhpur, India', 80);
  near.data.city.geo = [26.27, 73.02];
  const { fetchImpl } = fakeWaqi({ '/feed/geo:': near });
  const r = await getAir({ lat: 26.29, lon: 73.04 }, { token: 't', fetchImpl });
  assert.equal(r.source, 'waqi');
});

test('when WAQI is down, a demo city gets labelled demo data and anywhere else a 503', async () => {
  clearAirCache();
  const down = async () => new Response('bad gateway', { status: 502 });
  const r = await getAir({ city: 'Delhi' }, { token: 't', fetchImpl: down });
  assert.equal(r.source, 'demo');
  assert.match(r.note, /demo data/);
  await assert.rejects(getAir({ city: 'Ooty' }, { token: 't', fetchImpl: down }), (e) => e.status === 503);
});

test('without a token only demo-list cities answer, everything else is a 404', async () => {
  clearAirCache();
  assert.equal((await getAir({ city: 'Mysore' }, { token: '' })).source, 'demo');
  await assert.rejects(getAir({ city: 'asdfgh' }, { token: '' }), (e) => e.status === 404 && /No demo data/.test(e.message));
  await assert.rejects(getAir({ lat: 12.3, lon: 76.6 }, { token: '' }), (e) => e.status === 404);
});

test('distanceKm is roughly right', () => {
  assert.ok(Math.abs(distanceKm(28.61, 77.21, 19.08, 72.88) - 1150) < 20); // Delhi to Mumbai
});
