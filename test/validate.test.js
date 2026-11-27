import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocation, parseFamily, parseAir, parseChat, ValidationError } from '../src/validate.js';

test('parseLocation accepts cities and coordinates', () => {
  assert.deepEqual(parseLocation({ city: ' New Delhi ' }), { city: 'New Delhi' });
  assert.deepEqual(parseLocation({ lat: '28.61394', lon: '77.2090' }), { lat: 28.6139, lon: 77.209 });
});

test('parseLocation rejects bad input', () => {
  assert.throws(() => parseLocation({}), ValidationError);
  assert.throws(() => parseLocation({ city: '<script>' }), ValidationError);
  assert.throws(() => parseLocation({ city: 'delhi/../../etc' }), ValidationError);
  assert.throws(() => parseLocation({ lat: '200', lon: '0' }), ValidationError);
});

test('parseFamily fills safe defaults and drops junk', () => {
  const f = parseFamily({ family: { adults: 99, kidsAges: [9, 'x', 40, 5], schoolRun: '25:00', commute: 'jet', hasPurifier: 'yes', notes: 'a'.repeat(500) } });
  assert.equal(f.adults, 2);
  assert.deepEqual(f.kidsAges, [9, 5]);
  assert.equal(f.schoolRun, '07:30');
  assert.equal(f.commute, 'car');
  assert.equal(f.hasPurifier, false);
  assert.equal(f.notes.length, 280);
});

test('parseAir bounds the AQI', () => {
  assert.equal(parseAir({ air: { aqi: 342.4 } }).aqi, 342);
  assert.throws(() => parseAir({ air: { aqi: 900 } }), ValidationError);
  assert.throws(() => parseAir({}), ValidationError);
});

test('parseChat keeps the last ten valid messages and needs a user turn last', () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `m${i}` }));
  many.push({ role: 'user', text: 'last' });
  const out = parseChat({ messages: many });
  assert.ok(out.length <= 10);
  assert.equal(out.at(-1).text, 'last');
  assert.throws(() => parseChat({ messages: [{ role: 'system', text: 'hi' }] }), ValidationError);
  assert.throws(() => parseChat({ messages: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'a' }] }), ValidationError);
});
