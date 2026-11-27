import express from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAir, AirError } from './src/air.js';
import { makePlan, answer } from './src/assistant.js';
import { bestWindow, hourlyEstimate } from './src/aqi.js';
import { parseLocation, parseFamily, parseAir, parseChat, ValidationError } from './src/validate.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Small in-memory rate limiter: `limit` requests per `windowMs` per IP. */
export function rateLimit({ limit, windowMs }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip ?? 'unknown';
    const entry = hits.get(key);
    if (!entry || now - entry.start > windowMs) {
      hits.set(key, { start: now, count: 1 });
      if (hits.size > 10000) hits.delete(hits.keys().next().value);
      return next();
    }
    entry.count += 1;
    if (entry.count > limit) {
      res.set('Retry-After', String(Math.ceil((entry.start + windowMs - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Try again in a minute.' });
    }
    return next();
  };
}

function securityHeaders(_req, res, next) {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  next();
}

const withBest = (air) => ({ ...air, best: bestWindow(hourlyEstimate(air.aqi)) });

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, gemini: Boolean(process.env.GEMINI_API_KEY), liveAir: Boolean(process.env.WAQI_TOKEN) });
  });

  app.get('/api/air', rateLimit({ limit: 60, windowMs: 60_000 }), async (req, res, next) => {
    try {
      const air = await getAir(parseLocation(req.query));
      // Only real readings are cacheable; a 404 or 503 must not stick in the browser.
      res.set('Cache-Control', 'public, max-age=300');
      res.json(air);
    } catch (err) { next(err); }
  });

  const aiLimit = rateLimit({ limit: 20, windowMs: 60_000 });

  app.post('/api/plan', aiLimit, async (req, res, next) => {
    try {
      const air = withBest(parseAir(req.body));
      const family = parseFamily(req.body);
      res.json(await makePlan(air, family));
    } catch (err) { next(err); }
  });

  app.post('/api/chat', aiLimit, async (req, res, next) => {
    try {
      const messages = parseChat(req.body);
      const air = withBest(parseAir(req.body));
      const family = parseFamily(req.body);
      res.json(await answer(messages, air, family));
    } catch (err) { next(err); }
  });

  app.use(express.static(path.join(here, 'public'), { maxAge: '1h', extensions: ['html'] }));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
    if (err instanceof AirError) {
      res.set('Cache-Control', 'no-store');
      if (err.status === 503) res.set('Retry-After', '60');
      return res.status(err.status).json({ error: err.message });
    }
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') return res.status(400).json({ error: 'Invalid request body' });
    console.error('[server]', err);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  createApp().listen(port, (err) => {
    // Express 5 passes listen errors (e.g. port in use) here instead of throwing.
    if (err) {
      console.error(`Could not start on port ${port}: ${err.code === 'EADDRINUSE' ? 'another server is already using it. Stop it first.' : err.message}`);
      process.exit(1);
    }
    console.log(`ClearWinter on http://localhost:${port}`);
    console.log(`Gemini: ${process.env.GEMINI_API_KEY ? `on (${process.env.GEMINI_MODEL || 'gemini-3.8-flash'}, fallback ${process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-3.5-flash-lite'})` : 'off, using rule-based answers'}; live air: ${process.env.WAQI_TOKEN ? 'on' : 'off, using demo data'}`);
  });
}
