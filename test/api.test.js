import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

delete process.env.GEMINI_API_KEY;
delete process.env.WAQI_TOKEN;
const { createApp } = await import('../server.js');

let server, base;
before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('serves the site with security headers', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.match(await res.text(), /ClearWinter/);
});

test('health reports configuration', async () => {
  const body = await (await fetch(base + '/api/health')).json();
  assert.deepEqual(body, { ok: true, gemini: false, liveAir: false });
});

test('air endpoint returns a demo reading without a token', async () => {
  const res = await fetch(base + '/api/air?city=Delhi');
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.source, 'demo');
  assert.equal(body.aqi, 342);
  assert.equal(body.category.name, 'Very poor');
  assert.equal(body.tomorrow.hours.length, 17);
});

test('air endpoint returns 404 with a message for an unknown place, and it is not cached', async () => {
  const res = await fetch(base + '/api/air?city=asdfgh');
  const body = await res.json();
  assert.equal(res.status, 404);
  assert.match(body.error, /asdfgh/);
  assert.equal(body.aqi, undefined);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('air endpoint validates input', async () => {
  assert.equal((await fetch(base + '/api/air')).status, 400);
  assert.equal((await fetch(base + '/api/air?city=%3Cscript%3E')).status, 400);
});

test('plan endpoint returns a complete plan', async () => {
  const res = await post('/api/plan', { air: { aqi: 342 }, family: { kidsAges: [9], schoolRun: '07:15' } });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.source, 'rules');
  assert.ok(body.plan.routines.length >= 4);
  assert.ok(body.plan.indoor.length >= 3);
});

test('chat endpoint answers and rejects bad bodies', async () => {
  const ok = await post('/api/chat', { messages: [{ role: 'user', text: 'Can my kid play outside?' }], air: { aqi: 342 } });
  assert.equal(ok.status, 200);
  assert.match((await ok.json()).text, /AQI 342/);
  assert.equal((await post('/api/chat', { messages: [], air: { aqi: 342 } })).status, 400);
  const broken = await fetch(base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(broken.status, 400);
});

test('unknown API routes return JSON 404', async () => {
  const res = await fetch(base + '/api/nope');
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Not found' });
});
