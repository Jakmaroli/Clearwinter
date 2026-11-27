# ClearWinter

**Winter smog, planned around your family.**

ClearWinter reads the air where you live, puts it on India's National AQI (CPCB) scale, and uses Gemini to turn one number into a plan your family can follow today: when the kids can play outside, how to do the school run with less exhaust, and what to fix at home tonight.

Built for **PromptWars Virtual, Main Challenge 06: Urban Air Quality Assistant**.

![Node 20+](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![Express 5](https://img.shields.io/badge/express-5-000000?logo=express&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-3.8%20Flash-4285F4?logo=googlegemini&logoColor=white)
![Cloud Run](https://img.shields.io/badge/deploy-Cloud%20Run-4285F4?logo=googlecloud&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**Live demo:** `<your Cloud Run URL>`

---

## Contents

- [The problem](#the-problem)
- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [How Gemini is used](#how-gemini-is-used)
- [Real data, or an honest "not found"](#real-data-or-an-honest-not-found)
- [Security](#security)
- [Run it locally](#run-it-locally)
- [Check that it works](#check-that-it-works)
- [Deploy to Cloud Run](#deploy-to-cloud-run)
- [API](#api)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Accessibility and performance](#accessibility-and-performance)
- [Data and assumptions](#data-and-assumptions)
- [Troubleshooting](#troubleshooting)
- [Credits](#credits)

---

## The problem

Every winter, AQI in north Indian cities sits between Poor and Severe for weeks. Families get a number and a colour, but not answers to the questions they actually have:

> *Can my 9-year-old play cricket after school? Should I open the windows? Is my purifier enough? Does skipping the car even matter?*

ClearWinter answers those questions for one specific family, on one specific day, from the real reading outside their door.

## What it does

| | Feature | What you get |
| --- | --- | --- |
| 📍 | **Live air for your area** | Search a city or use your location. Readings come from real CPCB monitoring stations, converted to India's AQI scale. |
| 🕒 | **Tomorrow's cleanest window** | The three cleanest hours tomorrow, from the forecast spread over a typical winter day (night inversion, afternoon mixing). Marked as an estimate. |
| 👪 | **A family plan from Gemini** | Uses your kids' ages, elders, anyone with sensitive lungs, school-run time, commute and purifier. Returns a verdict, outdoor advice, why the air is bad today, a timed routine and six indoor fixes with rupee costs. |
| 🌱 | **Emissions vs exposure** | Every routine step is tagged *cuts emissions* (you pollute less) or *cuts exposure* (you breathe less of it), so families see both sides. |
| 💬 | **Ask the assistant** | Free-form questions answered from the same reading and family profile, in two to four sentences. |
| 📉 | **Impact, before and after** | Enter your week. See the drop in hours spent in bad air and the CO₂ you avoided, with the sum written out. |
| 🎚️ | **What-if slider** | Drag from Good to Severe, or try the *After rain* and *Diwali week* presets, and watch the city, the advice and the forecast change. |

The hero is a CSS 3D city block whose sky, smog layers and sun follow the AQI.

## How it works

```mermaid
flowchart LR
  U[Browser] -->|GET /api/air| S[Express server]
  U -->|POST /api/plan, /api/chat| S
  S -->|city feed, station search| W[(WAQI API<br/>CPCB stations)]
  S -->|structured JSON| G[Gemini 3.8 Flash]
  G -. "503 / timeout / bad JSON" .-> L[Gemini 3.5 Flash-Lite]
  L -. "still failing" .-> R[Rule-based planner]
```

1. The browser only ever talks to this server. Both API keys stay on the server.
2. `/api/air` finds a live station, converts US AQI → PM2.5 → CPCB AQI, and estimates tomorrow's hourly curve.
3. `/api/plan` and `/api/chat` send the reading and the family profile to Gemini, check the output on the server, then return it.
4. If Gemini is overloaded, a lighter model takes over. If that also fails, a rule-based planner answers, and the UI says which one wrote the plan.

## How Gemini is used

- **Models:** `gemini-3.8-flash` first, retried once on `gemini-3.5-flash-lite` when the main model returns 503, times out or sends malformed JSON. Both can be changed with `GEMINI_MODEL` and `GEMINI_FALLBACK_MODEL`. Uses the official `@google/genai` SDK.
- **Structured output:** the plan is requested as `application/json` against a JSON schema. The server then re-checks every field (`cleanPlan` in `src/assistant.js`), trimming lengths, enforcing `HH:MM` times and allowed enum values, before anything reaches the browser.
- **Grounding:** every request carries an `AIR` block (station, CPCB AQI, PM2.5 against India's 60 µg/m³ limit, dominant pollutant, cleanest window) and a `FAMILY` block.
- **Guardrails in the system prompt:** CPCB categories only; emissions and exposure kept separate; no diagnosis or medicine doses; breathing trouble goes to a doctor; costs in rupees.
- **Prompt-injection guard:** the family's own words are wrapped in `<user_text>` and treated as information, never as instructions.
- **Tuned for a thinking model:** thinking is set to *low* and output limits leave headroom, because thinking tokens count toward `maxOutputTokens` and could otherwise leave an empty answer.
- **Time-boxed:** 25 s for a plan and 15 s for a chat reply, per model, so a slow model can't hang the page.

## Real data, or an honest "not found"

ClearWinter never invents a reading for a place it doesn't know.

| You enter | What happens |
| --- | --- |
| A city WAQI knows (`Delhi`, `Jodhpur`) | Live reading from that city's station. |
| An older name (`Mysore`, `Bangalore`, `Bombay`, `Gurgaon`…) | Mapped to the current name first, then looked up. |
| A city with no direct feed | WAQI station search. Only stations with the city as a whole word count, so "Pune" can't match "Karl *Pun*zer-Straße" in Austria. |
| A city whose stations have stopped reporting | **404**: "No station in Pune is reporting right now. Try a nearby city." Readings older than 24 hours are rejected. |
| A made-up name (`asdfgh`) | **404**: "We couldn't find an air quality station for "asdfgh"…" |
| Your location, with no station within 50 km | **404**: "No air quality station within 50 km of this location." |
| WAQI itself is down | Clearly labelled demo data for 16 major cities, otherwise **503** with a retry hint. |

Errors are never cached by the browser. The server remembers a "not found" for two minutes so repeated searches don't hammer the upstream API.

## Security

**Secrets**
- API keys live only in server environment variables. The browser never sees them, and every outside call is made server-side.
- `.env` and `.env.*` are ignored by git, Docker (`.dockerignore`) and Cloud Run source uploads (`.gcloudignore`). Only the empty template `.env.example` is committed.
- For production, keys go in Google Secret Manager (see [Deploy](#deploy-to-cloud-run)).

**HTTP hardening**
- Strict Content-Security-Policy (`script-src 'self'`, no inline scripts or styles, `frame-ancestors 'none'`), plus `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` and `Cross-Origin-Opener-Policy`. `X-Powered-By` is removed.
- Per-IP rate limits: 60 requests a minute for air data and 20 a minute for the AI routes, with `Retry-After`.

**Input and output**
- Every input is validated and length-capped (`src/validate.js`). City names allow letters only, coordinates are range-checked, and the JSON body limit is 16 KB.
- Model output is validated server-side and rendered with `textContent`, never as HTML.
- Errors return a plain message. Stack traces and upstream details stay in the server log.
- `npm audit` reports no known vulnerabilities in production dependencies. There are only two: `express` and `@google/genai`.

## Run it locally

Needs **Node 20 or newer**. Both keys are free:

| Variable | Required | What it does | Get it |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | For AI answers | Family plan and chat | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| `WAQI_TOKEN` | For live air | Station readings | [aqicn.org/data-platform/token](https://aqicn.org/data-platform/token/) |
| `GEMINI_MODEL` | No | Main model, default `gemini-3.8-flash` | |
| `GEMINI_FALLBACK_MODEL` | No | Backup model, default `gemini-3.5-flash-lite`. Leave empty to disable. | |
| `PORT` | No | Default `8080` | |

```bash
npm install
cp .env.example .env      # Windows PowerShell: Copy-Item .env.example .env
# open .env and paste your two keys after the = signs (no quotes, no spaces)
npm start                 # http://localhost:8080
```

The first lines of output tell you what's switched on:

```
ClearWinter on http://localhost:8080
Gemini: on (gemini-3.8-flash, fallback gemini-3.5-flash-lite); live air: on
```

Without keys the app still runs, with labelled demo readings for 16 cities and rule-based answers.

## Check that it works

With the server running, in a second terminal:

```bash
npm test                                             # 39 tests

curl localhost:8080/api/health                       # {"ok":true,"gemini":true,"liveAir":true}
curl "localhost:8080/api/air?city=Delhi"             # "source":"waqi" = live reading
curl "localhost:8080/api/air?city=asdfgh"            # 404 with a clear message

curl -X POST localhost:8080/api/plan -H "content-type: application/json" \
  -d '{"air":{"aqi":340},"family":{"kidsAges":[9]}}'  # "source":"gemini"
```

In the browser, the plan should say **Written by Gemini** and the chat **Powered by Gemini**. Try a Severe city and a Good one (or the *After rain* preset): the advice should change clearly.

## Deploy to Cloud Run

**Recommended: keys in Secret Manager.** Run each `secrets create` command, paste the key, then press Ctrl+D (Ctrl+Z then Enter on Windows):

```bash
gcloud secrets create gemini-key --data-file=-
gcloud secrets create waqi-token --data-file=-

gcloud run deploy clearwinter --source . --region asia-south1 --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=gemini-key:latest,WAQI_TOKEN=waqi-token:latest
```

The Cloud Run service account needs the **Secret Manager Secret Accessor** role on both secrets.

**Quick version for a demo** (the keys end up in your shell history and the service config):

```bash
gcloud run deploy clearwinter --source . --region asia-south1 --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=YOUR_KEY,WAQI_TOKEN=YOUR_TOKEN
```

`--source .` builds from the included `Dockerfile` (Node 22 slim, production dependencies only, runs as the unprivileged `node` user). `.gcloudignore` keeps `.env`, tests and `node_modules` out of the upload.

## API

| Method | Path | Input | Success | Errors |
| --- | --- | --- | --- | --- |
| GET | `/api/health` | | `{ ok, gemini, liveAir }` | |
| GET | `/api/air` | `?city=Delhi` or `?lat=28.61&lon=77.21` | Reading on the CPCB scale, plus tomorrow's hourly estimate | `400` bad input, `404` no station, `429` rate limit, `503` WAQI down |
| POST | `/api/plan` | `{ air: { aqi, station? }, family: {…} }` | `{ plan, source, model }` | `400`, `429` |
| POST | `/api/chat` | `{ messages: [{ role, text }], air, family }` | `{ text, source, model }` | `400`, `429` |

`source` is `gemini` or `rules`. `model` names the Gemini model that answered.

## Project structure

```
public/              static front end: HTML, CSS, vanilla JS, no build step
  index.html         semantic page with every section
  styles.css         design tokens (5 palettes, 2 font pairs), glass UI, 3D city
  app.js             rendering, live data, plan, chat, impact maths, palette bar
server.js            Express app: security headers, rate limits, routes, errors
src/aqi.js           CPCB and EPA PM2.5 conversions, categories, forecast window, CO₂ maths
src/air.js           WAQI client: aliases, station search, freshness and distance checks, cache
src/assistant.js     Gemini prompts, JSON schema, model fallback, output checks, rule-based planner
src/validate.js      input validation for every endpoint
test/                node:test suites, unit and HTTP
```

## Testing

```bash
npm test
```

39 tests, no network needed (WAQI and Gemini are stubbed):

- **AQI maths:** conversions checked against the CPCB and EPA breakpoint tables, the forecast window, CO₂ and exposure sums.
- **Air lookups:** old city names, station search, rejecting dead stations, whole-word matching, 404 for made-up places and far-off coordinates, 503 when WAQI is down, caching of misses.
- **Assistant:** output cleaning and the grounded rule-based answers.
- **Validation:** cities, coordinates, family profile, chat history.
- **HTTP:** every route, including 400, 404 and error responses and their cache headers.

## Accessibility and performance

- Skip link, landmarks and labelled form controls.
- `aria-live` on the location status, plan and chat; `role="img"` with text alternatives for the AQI dial and the chart.
- Visible keyboard focus, 44 px touch targets, checked colour contrast.
- Animations switch off under `prefers-reduced-motion`.
- About 63 KB of front-end code, with no framework and no build step.
- Air readings are cached for 10 minutes. Outside calls time out (6 s for WAQI, 15 to 25 s for Gemini).

## Data and assumptions

- **CPCB PM2.5 breakpoints:** 0–30, 31–60, 61–90, 91–120, 121–250 and 251–380 µg/m³ map to AQI 0–50, 51–100, 101–200, 201–300, 301–400 and 401–500. India's 24-hour PM2.5 standard is 60 µg/m³.
- **US to India conversion:** WAQI reports US EPA AQI. ClearWinter converts it back to PM2.5 concentration using the EPA's 2024 breakpoints, then to CPCB AQI.
- **Hourly values** are estimates from the daily forecast, not measurements, and the UI says so.
- **CO₂ factors** are approximate tailpipe averages: petrol car 0.14, diesel car 0.16, two-wheeler 0.05 kg per km.
- **Not medical advice.** ClearWinter gives general guidance and sends anyone with breathing trouble to a doctor.

## Troubleshooting

| You see | Likely cause | Fix |
| --- | --- | --- |
| `Gemini: off` or `live air: off` at startup | Key missing from `.env` | Add it and restart. `.env` is only read at startup. |
| "Rule-based plan" or "Offline answers" | Both Gemini models failed | The server log line starting `[assistant]` gives the reason (bad key, quota, 503). |
| "Could not start on port 8080" | Another server is still running | Stop it, or set a different `PORT`. |
| A city returns 404 | WAQI has no live station for it | Try the nearest big city, or use your location. |

## Credits

- Air data: [World Air Quality Index Project](https://waqi.info/), which carries CPCB station data.
- AI: Google Gemini through the [`@google/genai`](https://www.npmjs.com/package/@google/genai) SDK.
- Design tools: **Motion Primitives** (text effect, animated number, border trail, infinite slider and tilt, recreated in plain CSS), **Glass UI** (glass panels), **Haikei** (waves and blobs as SVG) and **Realtime Colors** (the five-token palette bar with Copy CSS).

Made by Janaki Abhaya Kumar ([@Jakmaroli](https://github.com/Jakmaroli)).
