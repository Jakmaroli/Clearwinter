// ClearWinter front end. All text from the server or the user is set with
// textContent, never innerHTML, so nothing it contains can run.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('cw:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('cw:' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };

  // ---------- AQI helpers (mirror src/aqi.js) ----------
  const CATS = [
    { max: 50, name: 'Good', c: '#2E9E5B', advice: 'Open the windows and head out. A good day for the park.' },
    { max: 100, name: 'Satisfactory', c: '#7DB83A', advice: 'Fine for most. Sensitive lungs: save long runs for the afternoon.' },
    { max: 200, name: 'Moderate', c: '#D9B526', advice: 'Outdoor play is fine. Take the side lanes, not the main road.' },
    { max: 300, name: 'Poor', c: '#EE8A1F', advice: 'Keep outdoor play under an hour, mid-afternoon. Masks for the school run.' },
    { max: 400, name: 'Very poor', c: '#DD3E2A', advice: 'Play indoors today. N95s for the school run, windows shut after sunset.' },
    { max: 500, name: 'Severe', c: '#8E1B3A', advice: 'Stay in. Purifier on high in the bedroom, no outdoor exercise.' },
  ];
  const BP = [[0, 30, 0, 50], [31, 60, 51, 100], [61, 90, 101, 200], [91, 120, 201, 300], [121, 250, 301, 400], [251, 380, 401, 500]];
  const F = [1.12, 1.15, 1.12, 1.02, 0.9, 0.8, 0.72, 0.64, 0.6, 0.62, 0.7, 0.82, 0.95, 1.04, 1.1, 1.15, 1.18];
  const EF = { petrolCar: 0.14, dieselCar: 0.16, twoWheeler: 0.05 };
  const cat = (v) => CATS.find((c) => v <= c.max) || CATS[5];
  const pm25 = (a) => { const r = BP.find((b) => a <= b[3]) || BP[5]; return Math.round(r[0] + (Math.max(a, r[2]) - r[2]) * (r[1] - r[0]) / (r[3] - r[2])); };
  const fmtH = (h) => (h % 12 || 12) + (h < 12 ? ' am' : ' pm');
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => { const A = hex(a), B = hex(b); return A.map((v, i) => Math.round(v + (B[i] - v) * t)); };
  const rgba = (c, a) => `rgba(${c.join(',')},${a})`;

  // ---------- State ----------
  const state = { live: null, aqi: 342, whatIf: false, family: store.get('family', null), plan: store.get('plan', null), done: store.get('done', {}), messages: [] };

  // ---------- 3D diorama ----------
  const plate = $('#plate');
  const smog = [];
  function face(parent, css) { const d = document.createElement('div'); d.style.cssText = css; parent.appendChild(d); return d; }
  function buildCity() {
    const C = 84, R = 22, P = (i) => R + i * (C + R);
    const BLD = { top: '#EEF2F8', side: '#C3CDDC', front: '#9BA7BD' }, SCH = { top: '#F08A4B', side: '#EFE4D3', front: '#D2C3AD' }, TREE = { top: '#4FAE68', side: '#378C50', front: '#2B7442' };
    const win = (fl, pl, base, light) => `repeating-linear-gradient(${pl},${base} 0 5px,transparent 5px 11px),repeating-linear-gradient(${fl},${base} 0 6px,${light} 6px 10px)`;
    const box = (parent, x, y, w, d, h, k, lit, plain) => {
      const b = document.createElement('div'); b.className = 'bx'; b.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${d}px`;
      const L = lit ? 'rgba(255,208,138,.95)' : '#66738C';
      face(b, `left:0;top:0;width:${w}px;height:${d}px;transform:translateZ(${h}px);background:${k.top};box-shadow:inset 0 0 0 2px rgba(0,0,0,.06)`);
      face(b, `left:0;top:${d - h}px;width:${w}px;height:${h}px;transform-origin:50% 100%;transform:rotateX(-90deg);background:${plain ? k.front : win('180deg', '90deg', k.front, L)}`);
      face(b, `left:${w - h}px;top:0;width:${h}px;height:${d}px;transform-origin:100% 50%;transform:rotateY(90deg);background:${plain ? k.side : win('90deg', '180deg', k.side, L)}`);
      parent.appendChild(b); return b;
    };
    face(plate, 'left:0;top:446px;width:446px;height:24px;transform-origin:50% 0;transform:rotateX(-90deg);background:linear-gradient(#6A5F53,#4E453C)');
    face(plate, 'left:446px;top:0;width:24px;height:446px;transform-origin:0 50%;transform:rotateY(90deg);background:linear-gradient(90deg,#82766A,#5E544A)');
    [1, 2, 3].forEach((i) => {
      const m = P(i) - R / 2 - 1;
      face(plate, `left:0;top:${m}px;width:446px;height:2px;transform:translateZ(.5px);background:repeating-linear-gradient(90deg,rgba(255,255,255,.6) 0 8px,transparent 8px 18px)`);
      face(plate, `left:${m}px;top:0;width:2px;height:446px;transform:translateZ(.5px);background:repeating-linear-gradient(180deg,rgba(255,255,255,.6) 0 8px,transparent 8px 18px)`);
    });
    const lots = [['b', 0, 0, 150, .8, .8, 1], ['b', 0, 1, 110, .9, .6, 0], ['p', 0, 2], ['b', 0, 3, 130, .7, .8, 1], ['b', 1, 0, 190, .6, .6, 1], ['s', 1, 1], ['b', 1, 2, 90, .8, .8, 0], ['b', 1, 3, 70, .85, .7, 1], ['p', 2, 0], ['b', 2, 1, 80, .8, .8, 1], ['b', 2, 2, 120, .65, .65, 0], ['b', 2, 3, 50, .9, .85, 1], ['b', 3, 0, 60, .85, .8, 0], ['b', 3, 1, 40, .9, .9, 1], ['p', 3, 2], ['b', 3, 3, 34, .8, .7, 1]];
    lots.forEach((l) => {
      const [t, r, c] = l, x0 = P(c), y0 = P(r);
      face(plate, `left:${x0}px;top:${y0}px;width:${C}px;height:${C}px;border-radius:6px;transform:translateZ(1px);background:${t === 'p' ? '#8CC983' : '#D9DEE6'}`);
      if (t === 'b') { const w = Math.round(C * l[4]), d = Math.round(C * l[5]); box(plate, x0 + Math.round((C - w) / 2), y0 + Math.round((C - d) / 2), w, d, l[3], BLD, l[6]); }
      if (t === 's') { box(plate, x0 + 4, y0 + 6, C - 8, 46, 26, SCH, 1); face(plate, `left:${x0 + 10}px;top:${y0 + 60}px;width:${C - 20}px;height:18px;border-radius:4px;transform:translateZ(2px);background:#E9A15F`); }
      if (t === 'p') [[12, 12, 20], [50, 16, 26], [18, 50, 22], [52, 52, 30]].forEach((a) => box(plate, x0 + a[0], y0 + a[1], 18, 18, a[2], TREE, 0, 1));
    });
    const CW = { top: '#FFFFFF', side: '#DCE2EB', front: '#B5BFD0' }, CR = { top: '#F47A62', side: '#DA4E3B', front: '#B53D2F' };
    const mid = (i) => P(i) - R / 2;
    [[`left:0;top:${mid(1) - 10}px;width:18px;height:9px;animation:dx 9s linear infinite`, 18, 9, CW],
      [`left:0;top:${mid(3) + 1}px;width:18px;height:9px;animation:dx 11s linear -4s infinite reverse`, 18, 9, CR],
      [`left:${mid(2) + 1}px;top:0;width:9px;height:18px;animation:dy 10s linear -2s infinite`, 9, 18, CW]].forEach(([css, w, d, k]) => {
      const wrap = document.createElement('div'); wrap.className = 'bx'; wrap.style.cssText = css; plate.appendChild(wrap); box(wrap, 0, 0, w, d, 7, k, 0, 1);
    });
    [[26, .9, 'drift 14s'], [72, .75, 'drift2 17s'], [134, .6, 'drift 21s']].forEach((d, i) => {
      const p = face(plate, `left:-80px;top:-80px;width:606px;height:606px;pointer-events:none;transform:translateZ(${d[0]}px);transition:opacity .6s`);
      const a = face(p, `left:${8 + i * 10}%;top:${12 + i * 6}%;width:62%;height:62%;border-radius:50%;animation:${d[2]} ease-in-out infinite`);
      const b = face(p, `left:${36 - i * 6}%;top:${34 + i * 4}%;width:58%;height:58%;border-radius:50%;animation:${i % 2 ? 'drift' : 'drift2'} ${16 + i * 3}s ease-in-out infinite`);
      smog.push({ p, a, b, k: d[1] });
    });
  }
  let tilt = { rx: 58, rz: 45 }, raf = 0;
  const setTilt = () => { plate.style.transform = `rotateX(${tilt.rx}deg) rotateZ(${tilt.rz}deg)`; raf = 0; };
  const stage = $('#stage');
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = stage.getBoundingClientRect();
    tilt = { rx: 58 - ((e.clientY - r.top) / r.height - 0.5) * 10, rz: 45 + ((e.clientX - r.left) / r.width - 0.5) * 18 };
    if (!raf) raf = requestAnimationFrame(setTilt);
  });
  stage.addEventListener('pointerleave', () => { tilt = { rx: 58, rz: 45 }; setTilt(); });

  // ---------- Render air ----------
  function renderAir() {
    const a = state.aqi, c = cat(a), t = Math.min(1, Math.max(0, (a - 40) / 360));
    const hero = $('#today');
    hero.style.setProperty('--sky1', rgba(mix('#2F5BE0', '#6B5C49', t), 1));
    hero.style.setProperty('--sky2', rgba(mix('#A9C8FF', '#CDB794', t), 1));
    $('#sun').style.opacity = (1 - t * 0.7).toFixed(2);
    const sc = mix('#FFFFFF', '#9C8463', t);
    smog.forEach((s) => {
      s.p.style.opacity = (0.04 + t * s.k).toFixed(2);
      const g = `radial-gradient(closest-side,${rgba(sc, .85)},${rgba(sc, 0)})`;
      s.a.style.background = g; s.b.style.background = g;
    });
    const num = $('#aqi-num');
    num.style.setProperty('--n', a);
    num.setAttribute('aria-label', `AQI ${a}, ${c.name}`);
    $('#cat-dot').style.background = c.c;
    $('#cat-name').textContent = c.name;
    const pm = state.live && !state.whatIf && state.live.pm25 !== null ? state.live.pm25 : pm25(a);
    const ratio = pm / 60;
    $('#pm').textContent = `PM2.5 about ${Math.round(pm)} µg/m³, ${ratio >= 1.05 ? ratio.toFixed(1) + '× India’s 24-hour limit' : 'within India’s 24-hour limit'}`;
    $('#advice').textContent = c.advice;
    $('#range-read').textContent = `AQI ${a}, ${c.name}`;
    $('#aqi-range').value = a;
    $('#aqi-range').setAttribute('aria-valuetext', `AQI ${a}, ${c.name}`);
    if (state.whatIf) {
      $('#station').textContent = 'What-if mode';
      $('#src-badge').textContent = 'Not a live reading';
    } else if (state.live) {
      const when = new Date(state.live.updatedAt);
      $('#station').textContent = `${state.live.station}${isNaN(when) ? '' : ', ' + when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      $('#src-badge').textContent = state.live.source === 'waqi' ? 'Live' : 'Demo data';
    }
    const tomorrow = state.whatIf ? a : (state.live?.daily?.find((d) => d.day === 'tomorrow')?.aqi ?? a);
    const hours = F.map((f, i) => ({ h: 6 + i, v: Math.min(500, Math.round(tomorrow * f)) }));
    let bi = 0, bs = Infinity;
    for (let i = 0; i + 3 <= hours.length; i++) { const s = hours[i].v + hours[i + 1].v + hours[i + 2].v; if (s < bs) { bs = s; bi = i; } }
    const best = `${fmtH(hours[bi].h)} to ${fmtH(hours[bi].h + 3)}`;
    $('#best').textContent = best;
    const bars = $('#fc-bars'), lbls = $('#fc-lbls');
    if (!bars.children.length) hours.forEach(() => { bars.appendChild(el('span')); lbls.appendChild(el('span')); });
    hours.forEach((x, i) => {
      const s = bars.children[i]; s.style.height = Math.max(6, Math.round(x.v / 5)) + '%'; s.style.background = cat(x.v).c; s.title = `${fmtH(x.h)}: AQI ${x.v}`;
      lbls.children[i].textContent = i % 4 === 0 ? fmtH(x.h).replace(' ', '') : '';
    });
    bars.setAttribute('aria-label', `Estimated hourly AQI tomorrow, 6 am to 10 pm. Lowest from ${best}.`);
    state.best = best;
  }

  // ---------- Live data ----------
  const status = $('#loc-status');
  async function loadAir(params) {
    status.textContent = 'Checking the nearest station…';
    status.classList.remove('is-error');
    try {
      const res = await fetch('/api/air?' + new URLSearchParams(params));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load air data');
      state.live = data; state.whatIf = false; state.aqi = data.aqi;
      status.textContent = data.note || (data.source === 'demo' ? 'Showing demo data. Add a WAQI token on the server for live readings.' : `Live reading from ${data.station}.`);
      if (params.city) store.set('city', params.city);
      renderAir();
    } catch (err) {
      // Say plainly that the card below is still the previous place, not this search.
      status.textContent = err.message + (state.live ? ` Still showing ${state.live.station}.` : '');
      status.classList.add('is-error');
    }
  }
  $('#loc-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const city = $('#city').value.trim();
    if (city.length < 2) { status.textContent = 'Type a city or area name.'; $('#city').focus(); return; }
    loadAir({ city });
  });
  $('#geo').addEventListener('click', () => {
    if (!navigator.geolocation) { status.textContent = 'Location is not available in this browser.'; return; }
    status.textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition(
      (p) => loadAir({ lat: p.coords.latitude.toFixed(3), lon: p.coords.longitude.toFixed(3) }),
      () => { status.textContent = 'Location was not shared. Type your city instead.'; },
      { timeout: 8000, maximumAge: 600000 });
  });
  $('#aqi-range').addEventListener('input', (e) => { state.whatIf = true; state.aqi = Number(e.target.value); renderAir(); });
  $('#presets').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.aqi === 'live') { state.whatIf = false; state.aqi = state.live ? state.live.aqi : 342; }
    else { state.whatIf = true; state.aqi = Number(b.dataset.aqi); }
    renderAir();
  });

  // ---------- Tips strip ----------
  const TIPS = ['Afternoons are usually the cleanest winter hours', 'A snug N95 beats any cloth mask', 'No air leaking at the nose means it fits', 'Shut windows from sunset to mid-morning', 'Houseplants will not clean smoggy air', 'Run the purifier before bedtime, not after', 'Wet-mop instead of sweeping on bad days'];
  const marq = $('#marq');
  TIPS.concat(TIPS).forEach((t, i) => { const s = el('span', '', t); if (i >= TIPS.length) s.setAttribute('aria-hidden', 'true'); marq.appendChild(s); });

  // ---------- Family and plan ----------
  const ff = $('#family-form');
  function readFamily() {
    const kids = $('#f-kids').value.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 18);
    return {
      city: (state.live?.station || $('#city').value || 'Delhi').slice(0, 60).replace(/[^\p{L}\p{M} .,'()-]/gu, ''),
      adults: Number($('#f-adults').value) || 2, elders: Number($('#f-elders').value) || 0, kidsAges: kids,
      schoolRun: $('#f-school').value || '07:30', commute: $('#f-commute').value,
      hasPurifier: $('#f-purifier').checked, sensitive: $('#f-sensitive').checked, notes: $('#f-notes').value.trim(),
    };
  }
  function fillFamily(f) {
    if (!f) return;
    $('#f-adults').value = f.adults; $('#f-elders').value = f.elders; $('#f-kids').value = (f.kidsAges || []).join(', ');
    $('#f-school').value = f.schoolRun; $('#f-commute').value = f.commute; $('#f-purifier').checked = !!f.hasPurifier; $('#f-sensitive').checked = !!f.sensitive; $('#f-notes').value = f.notes || '';
  }
  const airPayload = () => ({ aqi: state.aqi, station: state.whatIf ? 'what-if scenario' : (state.live?.station || ''), dominant: state.live?.dominant || 'pm25' });

  ff.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#plan-btn'); btn.disabled = true; btn.firstElementChild.textContent = 'Making your plan…';
    state.family = readFamily(); store.set('family', state.family);
    try {
      const res = await fetch('/api/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ air: airPayload(), family: state.family }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not make a plan');
      state.plan = { ...data.plan, source: data.source, aqi: state.aqi }; state.done = {};
      store.set('plan', state.plan); store.set('done', {});
      renderPlan();
      $('#plan-out').scrollIntoView({ block: 'nearest' });
    } catch (err) {
      $('#plan-head').textContent = err.message;
    } finally {
      btn.disabled = false; btn.firstElementChild.textContent = 'Make today’s plan';
    }
  });

  function renderPlan() {
    const p = state.plan;
    const sched = $('#sched'), hacks = $('#hacks');
    sched.replaceChildren(); hacks.replaceChildren();
    if (!p) {
      sched.appendChild(el('li', 'empty', 'Make a plan above and your hour-by-hour routine appears here.'));
      hacks.appendChild(el('p', 'empty', 'Your indoor fixes appear here once you make a plan.'));
      renderDone(); return;
    }
    $('#plan-head').textContent = p.headline;
    $('#plan-outdoor').textContent = p.outdoor;
    $('#plan-why').textContent = p.why;
    $('#plan-src').textContent = p.source === 'gemini' ? 'Written by Gemini' : 'Rule-based plan';
    p.routines.forEach((r, i) => {
      const li = el('li'); const id = 'rt-' + i;
      const lab = el('label'); lab.htmlFor = id; if (state.done[i]) lab.classList.add('done');
      const [hh, mm] = r.time.split(':').map(Number);
      const t = el('span', 't', `${hh % 12 || 12}:${String(mm).padStart(2, '0')}`); t.appendChild(el('small', '', hh < 12 ? 'am' : 'pm'));
      const txt = el('span', 'txt'); txt.append(el('span', 'tt', r.title), el('span', 'td', r.detail));
      const tg = el('span', 'tg'); const tag = el('span', 'tag ' + r.effect, r.effect === 'emissions' ? 'Cuts emissions' : 'Cuts exposure');
      const cb = el('input'); cb.type = 'checkbox'; cb.id = id; cb.checked = !!state.done[i];
      cb.addEventListener('change', () => { state.done[i] = cb.checked; lab.classList.toggle('done', cb.checked); store.set('done', state.done); renderDone(); });
      tg.append(tag, cb); lab.append(t, txt, tg); li.appendChild(lab); sched.appendChild(li);
    });
    const ICON = 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM8 13c1.5-1.5 2.5 1.5 4 0s2.5 1.5 4 0M8 9.5c1.5-1.5 2.5 1.5 4 0s2.5 1.5 4 0';
    p.indoor.forEach((h, i) => {
      const a = el('article', 'glass2 hack');
      const top = el('div', 'row-between');
      const hi = el('span', 'hi'); hi.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="${ICON}"/></svg>`;
      top.append(hi, el('span', 'strong', '#' + (i + 1)));
      const meta = el('div', 'meta'); const imp = el('span', 'nowrap', `${h.impact[0].toUpperCase() + h.impact.slice(1)} impact`);
      const segs = el('span', 'segs'); const n = { high: 3, medium: 2, low: 1 }[h.impact];
      for (let k = 0; k < 3; k++) segs.appendChild(el('i', k < n ? 'on' : ''));
      imp.appendChild(segs); meta.append(el('span', 'strong nowrap', h.cost), imp);
      a.append(top, el('h3', '', h.title), el('p', '', h.detail), meta); hacks.appendChild(a);
    });
    renderDone();
  }
  function renderDone() {
    const total = state.plan ? state.plan.routines.length : 0;
    const n = Object.keys(state.done).filter((k) => state.done[k] && Number(k) < total).length;
    $('#ring').style.setProperty('--p', total ? Math.round(n / total * 100) + '%' : '0%');
    $('#ring-num').textContent = `${n}/${total}`;
    $('#done-text').textContent = total ? `${n} of ${total} swaps done today` : 'No plan yet';
  }

  // ---------- Chat ----------
  const msgs = $('#msgs');
  function addMsg(role, text) { const m = el('div', 'msg ' + role, text); msgs.appendChild(m); msgs.scrollTop = msgs.scrollHeight; return m; }
  async function ask(text) {
    const q = text.trim().slice(0, 1000); if (!q) return;
    state.messages.push({ role: 'user', text: q }); addMsg('user', q);
    const typing = addMsg('assistant typing', 'Thinking…');
    try {
      const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: state.messages.slice(-10), air: airPayload(), family: state.family || readFamily() }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No answer');
      typing.className = 'msg assistant'; typing.textContent = data.text;
      state.messages.push({ role: 'assistant', text: data.text });
      $('#chat-sub').textContent = data.source === 'gemini' ? 'Powered by Gemini' : 'Offline answers (no Gemini key)';
    } catch (err) {
      typing.className = 'msg assistant'; typing.textContent = 'Sorry, ' + err.message.toLowerCase() + '.';
      state.messages.pop();
    }
  }
  $('#chat-form').addEventListener('submit', (e) => { e.preventDefault(); const i = $('#ask-input'); ask(i.value); i.value = ''; });
  $('#suggest').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) ask(b.textContent); });
  addMsg('assistant', 'Hi! Ask me anything about today’s air, your routine or your home.');

  // ---------- Impact ----------
  function renderImpact() {
    const v = (id) => Math.max(0, Number($(id).value) || 0);
    const trips = v('#i-trips'), km = v('#i-km'), veh = $('#i-veh').value, share = Number($('#i-share').value);
    const before = v('#i-before'), after = v('#i-after');
    const sharePart = share > 1 ? 1 - 1 / share : 1;
    const co2 = Math.round(trips * km * EF[veh] * sharePart * 10) / 10;
    const drop = before ? Math.round((1 - after / before) * 100) : 0;
    $('#k-exp').textContent = (drop >= 0 ? drop : 0) + '%';
    $('#k-exp-n').textContent = drop < 0 ? `Up ${-drop}% on last week` : `${before} h down to ${after} h`;
    $('#k-co2').textContent = co2 + ' kg';
    $('#k-co2-n').textContent = `${trips} trips × ${km} km`;
    $('#impact-h').textContent = drop > 0 ? `This week your family spent ${drop}% less time in bad air` : 'See what your swaps add up to';
    const max = Math.max(before, after, 1);
    const cmp = $('#cmp'); cmp.replaceChildren();
    [['Last week', before, ''], ['This week', after, 'now']].forEach(([l, h, c]) => {
      const r = el('div', 'r ' + c); const tr = el('div', 'tr'); const bar = el('i'); bar.style.width = (h / max * 100) + '%'; tr.appendChild(bar);
      r.append(el('span', 'sm strong', l), tr, el('span', 'v', h + ' h')); cmp.appendChild(r);
    });
    $('#k-sum').textContent = `${trips} trips × ${km} km × ${EF[veh]} kg CO₂/km${share > 1 ? ` × ${Math.round(sharePart * 100)}% (shared ride)` : ''} = ${co2} kg CO₂. Emission factors are approximate tailpipe averages.`;
  }
  $('#impact-form').addEventListener('input', renderImpact);

  // ---------- Palette bar (Realtime Colors tokens) ----------
  const PALS = {
    clear: ['Clear morning', '#F7F9FB', '#2D5BFF', '#FF6A3D'], haze: ['Ochre haze', '#F4ECE1', '#9A5B1E', '#2D5BFF'],
    night: ['Night shift', '#0E1424', '#86A8FF', '#FF8A65'], mint: ['Fresh lungs', '#F0FAF5', '#0B7D5E', '#FF5C7A'],
    saffron: ['Saffron dusk', '#FFF6EC', '#C2410C', '#1C6ED6'],
  };
  const FONTS = { sora: 'Sora + Inter', unbounded: 'Unbounded + Manrope' };
  const TOKENS = [['Text', '--ink'], ['Background', '--bg'], ['Primary', '--pri'], ['Secondary', '--sec'], ['Accent', '--acc']];
  const body = document.body;
  function renderBar() {
    const cs = getComputedStyle(body);
    const pals = $('#pals'), fonts = $('#fonts'), toks = $('#tokens');
    pals.replaceChildren(); fonts.replaceChildren(); toks.replaceChildren();
    Object.entries(PALS).forEach(([k, [name, ...cols]]) => {
      const b = el('button', 'pal'); b.type = 'button'; b.setAttribute('aria-pressed', String(body.dataset.palette === k));
      const sw = el('span'); cols.forEach((c) => { const i = el('i'); i.style.background = c; sw.appendChild(i); });
      b.append(sw, document.createTextNode(name));
      b.addEventListener('click', () => { body.dataset.palette = k; store.set('palette', k); renderBar(); });
      pals.appendChild(b);
    });
    Object.entries(FONTS).forEach(([k, name]) => {
      const b = el('button', 'pal', name); b.type = 'button'; b.setAttribute('aria-pressed', String(body.dataset.font === k));
      b.addEventListener('click', () => { body.dataset.font = k; store.set('font', k); renderBar(); });
      fonts.appendChild(b);
    });
    TOKENS.forEach(([label, v]) => {
      const val = cs.getPropertyValue(v).trim();
      const t = el('span', 'tok'); const i = el('i'); i.style.background = val;
      t.append(i, el('span', '', label), el('em', '', val)); toks.appendChild(t);
    });
  }
  $('#copy-css').addEventListener('click', async () => {
    const cs = getComputedStyle(body);
    const css = ':root {\n' + TOKENS.map(([l, v]) => `  --${l.toLowerCase()}: ${cs.getPropertyValue(v).trim()};`).join('\n') + '\n}';
    const btn = $('#copy-css');
    try { await navigator.clipboard.writeText(css); btn.textContent = 'Copied'; } catch { btn.textContent = 'Copy failed'; }
    setTimeout(() => { btn.textContent = 'Copy CSS'; }, 1600);
  });
  $('#hide-bar').addEventListener('click', () => { $('.palbar').hidden = true; store.set('barHidden', true); });

  // ---------- Boot ----------
  body.dataset.palette = store.get('palette', 'clear');
  body.dataset.font = store.get('font', 'sora');
  if (store.get('barHidden', false)) $('.palbar').hidden = true;
  buildCity(); setTilt();
  fillFamily(state.family);
  const city = store.get('city', 'Delhi'); $('#city').value = city;
  renderAir(); renderPlan(); renderImpact(); renderBar();
  loadAir({ city });
})();
