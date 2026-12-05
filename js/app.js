/* TrailPrep — UI. Vanilla JS, data stored on the device (localStorage). */
(function () {
  'use strict';
  const { D, DAYS, DAYS_LONG, TYPES, PHASES, fmtDur, fmtPace } = Plan;
  const T = I18N.T;
  const KEY = 'trailprep.v1';
  const APP_VERSION = '10';   // shown at the bottom of Settings — keep in step with VERSION in sw.js

  // ---------- state ----------
  function loadState() {
    const def = Plan.defaultState();
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* storage blocked */ }
    if (!s || s.version !== 1) return def;
    return Object.assign({}, def, s, {
      profile: Object.assign({}, def.profile, s.profile),
      football: Object.assign({}, def.football, s.football),
      overrides: s.overrides || {}, logs: s.logs || {}, coachHistory: s.coachHistory || [],
      strava: Object.assign({}, def.strava, s.strava), activities: s.activities || {},
      calendar: Object.assign({}, def.calendar, s.calendar),
    });
  }
  // language: profile.lang = 'auto' (iPhone language), 'en' or 'fr'
  function applyLang() {
    const want = state.profile.lang || 'auto';
    I18N.set(want === 'auto' ? ((navigator.language || 'en').toLowerCase().startsWith('fr') ? 'fr' : 'en') : want);
    Plan.relabel();
    document.documentElement.lang = I18N.lang;
    document.querySelectorAll('[data-t]').forEach(el => { el.textContent = T(el.dataset.t); });
    document.querySelectorAll('[data-t-label]').forEach(el => { el.setAttribute('aria-label', T(el.dataset.tLabel)); });
  }

  let state = loadState();
  applyLang();
  let plan = Plan.generate(state);
  let storageOk = true;

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); storageOk = true; }
    catch (e) { if (storageOk) toast(T('Storage unavailable — changes will not be kept')); storageOk = false; }
    applyLang();
    plan = Plan.generate(state);
  }

  const ui = { tab: 'today', week: null, fff: null, coachDraft: '', coachReply: '', coachParsed: null, stravaCode: null };

  // ---------- helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const loc = () => I18N.locale();
  const fmtShort = d => D.parse(d).toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
  const fmtDay = d => D.parse(d).toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtLong = d => D.parse(d).toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const today = () => D.today();

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
  function setPath(obj, path, v) {
    const ks = path.split('.'); const last = ks.pop();
    ks.reduce((o, k) => o[k], obj)[last] = v;
  }

  function dayFor(date) {
    const d = Plan.dayOf(plan, date);
    if (d) return d;
    return { date, wd: D.wd(date), football: Plan.footballOn(state, date), sessions: [], outside: true };
  }
  function findSession(date, id) {
    const d = dayFor(date);
    return [...d.football, ...d.sessions].find(s => s.id === id) || null;
  }
  const strip = s => Object.assign({ type: s.type, title: s.title, durationMin: +s.durationMin || 0, distanceKm: +s.distanceKm || 0, rpe: +s.rpe || 3, details: s.details || '' },
    Array.isArray(s.steps) ? { steps: s.steps } : {}, s.where ? { where: s.where } : {}, s.bring ? { bring: s.bring } : {});

  // "How to do it" block of the session sheet: steps with effort/pace, why, where, what to bring, fuelling.
  function guideHtml(s, w) {
    const g = Plan.guide(s, state.profile, w ? w.phase : 'build');
    const pace = z => z.pace ? `${fmtPace(z.pace[0])}–${fmtPace(z.pace[1])}/km` : '';
    const zByKey = Object.fromEntries(g.zones.map(z => [z.key, z]));
    let h = '';
    if (g.steps.length) {
      h += `<h4>${T('How to do it')}</h4><ol class="steps-guide">${g.steps.map(x => {
        const z = zByKey[x.effort];
        return `<li class="eff-${esc(x.effort)}"><div class="sg-h"><b>${esc(x.label)}</b><span>${esc(x.dur)}</span></div>
          ${z ? `<div class="sg-eff">${esc(z.name)}${z.rpe !== '—' ? ' · RPE ' + esc(z.rpe) : ''}${pace(z) ? ' · ' + pace(z) : ''}</div>` : ''}
          ${x.note ? `<div class="sg-note">${esc(x.note)}</div>` : ''}${x.rec ? `<div class="sg-rec">↺ ${esc(x.rec)}</div>` : ''}</li>`;
      }).join('')}</ol>`;
    }
    if (g.zones.length) {
      h += `<details class="mt"><summary class="small"><b>${T('How should it feel?')}</b></summary><ul class="small feel">${g.zones.map(z =>
        `<li><b>${esc(z.name)}</b>${z.rpe !== '—' ? ' (RPE ' + esc(z.rpe) + ')' : ''}${pace(z) ? ' · ' + pace(z) : ''}: ${esc(z.feel)}</li>`).join('')}</ul>
        <p class="small muted">${T('Paces come from your easy pace ({p}/km). On trail, hills or in the heat, go by feel, not by pace.', { p: fmtPace(state.profile.easyPaceSec) })}</p></details>`;
    }
    if (g.why) h += `<p class="small"><b>${T('Why:')}</b> ${esc(g.why)}</p>`;
    if (g.where) h += `<p class="small"><b>${T('Where:')}</b> ${esc(g.where)}</p>`;
    if (g.bring) h += `<p class="small"><b>${T('Bring:')}</b> ${esc(g.bring)}</p>`;
    if (g.fuel) {
      const f = g.fuel, li = a => a.map(t => `<li>${esc(t)}</li>`).join('');
      h += `<div class="card fuel"><div class="fieldlabel">${T('Eating &amp; drinking · carbs {c} · water {w}', { c: esc(f.carbs), w: esc(f.water) })}</div>
        <b class="small">${T('Before')}</b><ul class="small">${li(f.before)}</ul>
        <b class="small">${T('During')}</b><ul class="small">${li(f.during)}</ul>
        <details><summary class="small">${T('Food ideas (carbs)')}</summary><ul class="small">${li(f.examples)}</ul></details>
        <b class="small">${T('After')}</b><ul class="small">${li(f.after)}</ul></div>`;
    }
    if (g.notes) h += `<details class="mt"${g.steps.length ? '' : ' open'}><summary class="small">${T('Coach notes')}</summary><p class="details">${esc(g.notes)}</p></details>`;
    return h;
  }

  // Replace the running/strength sessions of a day; keep logs attached to sessions that survive.
  // Fixed sessions (team run) are never stored in overrides: the plan always re-adds them, and their logs stay.
  function setDay(date, sessions) {
    sessions = sessions.filter(s => !s.fixed && s.type !== 'teamrun');
    const moved = {};
    sessions.forEach((s, i) => { if (s.id && state.logs[s.id]) moved[date + '-o' + i] = state.logs[s.id]; });
    const old = dayFor(date).sessions.filter(s => !s.fixed);
    old.forEach(s => { delete state.logs[s.id]; });   // ids change; surviving logs were re-keyed above
    Object.assign(state.logs, moved);
    state.overrides[date] = sessions.map(strip);
  }

  function weekProgress(w) {
    let doneKm = 0, doneLoad = 0;
    for (const d of w.days) {
      for (const s of [...d.football, ...d.sessions]) {
        const log = state.logs[s.id];
        if (!log || log.status !== 'done') continue;
        if (Plan.isRun(s)) doneKm += +(log.distanceKm != null && log.distanceKm !== '' ? log.distanceKm : s.distanceKm) || 0;
        doneLoad += (+log.durationMin || s.durationMin) * (+log.rpe || s.rpe);
      }
      for (const a of extrasOn(d.date)) {           // Strava activities that are not in the plan
        if (a.kind === 'run') doneKm += a.distanceKm;
        doneLoad += a.movingMin * (a.kind === 'football' ? 7 : 4);
      }
    }
    return { doneKm: Math.round(doneKm * 10) / 10, doneLoad: Math.round(doneLoad) };
  }

  const extrasOn = date => Object.values(state.activities || {}).filter(a => a.date === date && !a.sessionId);
  const stravaConnected = () => !!(state.strava && state.strava.refreshToken);
  const KIND = { run: 'Run', football: 'Football', strength: 'Strength', cross: 'Other sport' };
  const kindLabel = a => (KIND[a.kind] ? T(KIND[a.kind]) : a.sport);

  function activityCard(a) {
    const meta = [a.movingMin ? fmtDur(a.movingMin) : '', a.distanceKm ? a.distanceKm + ' km' : '', a.elevGain ? a.elevGain + ' m D+' : ''].filter(Boolean).join(' · ');
    return `<button class="sess t-extra logged done" data-action="open-act" data-act="${esc(a.id)}">
      <span class="sess-type">Strava · ${esc(kindLabel(a))} · ${T('not planned')}</span>
      <span class="sess-title">${esc(a.name)}</span>
      <span class="sess-meta">${meta}</span><span class="st done" aria-label="done">✓</span></button>`;
  }

  // ---------- render pieces ----------
  function sessionCard(s) {
    const log = state.logs[s.id];
    const meta = [s.durationMin ? fmtDur(s.durationMin) : '', s.distanceKm ? '~' + Math.round(s.distanceKm) + ' km' : '', s.rpe ? 'RPE ' + s.rpe : '']
      .filter(Boolean).join(' · ');
    const status = log ? (log.status === 'done' ? '<span class="st done" aria-label="done">✓</span>' : '<span class="st skipped" aria-label="skipped">–</span>') : '';
    return `<button class="sess t-${esc(s.type)}${log ? ' logged ' + esc(log.status) : ''}" data-action="open" data-id="${esc(s.id)}" data-date="${s.date}">
      <span class="sess-type">${esc((TYPES[s.type] || {}).label || s.type)}</span>
      <span class="sess-title">${esc(s.title)}</span>
      <span class="sess-meta">${meta}</span>${status}</button>`;
  }

  function restLabel(d) {
    if (d.preRace) return T('Rest — race tomorrow. Prepare your kit, eat a bit more carbs.');
    if (d.postRace) return T("Rest or 20–30' walk / easy spin — day after the race");
    if (d.preMatch) return T('Rest — match tomorrow');
    if (d.postMatch) return T('Rest or mobility — day after the match');
    return T('Rest');
  }

  function dayBody(d) {
    const items = [...d.football, ...d.sessions];
    const extras = extrasOn(d.date).map(activityCard).join('');
    if (!items.length) return extras || `<div class="rest">${restLabel(d)}</div>`;
    return items.map(sessionCard).join('') + extras;
  }

  function stravaLine() {
    const s = state.strava || {};
    if (!stravaConnected()) {
      return `<div class="syncline">${T('Log your runs automatically:')} <button class="link" data-action="goto-settings">${T('connect Strava')}</button></div>`;
    }
    if (syncing) return `<div class="syncline">${T('Strava · syncing…')}</div>`;
    const ago = s.lastSync ? Math.round((Date.now() - s.lastSync) / 60000) : null;
    const when = ago == null ? T('never') : ago < 1 ? T('just now') : ago < 60 ? T('{m} min ago', { m: ago })
      : new Date(s.lastSync).toLocaleString(loc(), { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return `<div class="syncline">${T('Strava · synced {w}', { w: when })}${s.lastError ? ' · <span class="err">' + esc(s.lastError) + '</span>' : ''}
      <button class="link" data-action="strava-sync">${T('Sync')}</button></div>`;
  }

  function warnings(w) {
    return (w.warnings || []).map(t => `<div class="warn">${esc(t)}</div>`).join('');
  }

  function weekSummary(w) {
    const pr = weekProgress(w);
    const pct = w.plannedKm ? clamp(Math.round(pr.doneKm / w.plannedKm * 100), 0, 100) : 0;
    const total = w.runLoad + w.footLoad || 1;
    return `<div class="card">
      <div class="row"><span>${T('Running')}</span><b>${pr.doneKm} / ${w.plannedKm} km</b></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="row mt"><span>${T('Planned load')} <small class="muted">(min × RPE)</small></span><b>${w.runLoad + w.footLoad}</b></div>
      <div class="split"><i class="run" style="width:${Math.round(w.runLoad / total * 100)}%"></i><i class="foot" style="width:${Math.round(w.footLoad / total * 100)}%"></i></div>
      <div class="legend"><span><i class="run"></i>${T('Running + strength')} ${w.runLoad}</span><span><i class="foot"></i>${T('Football')} ${w.footLoad}</span></div>
    </div>${warnings(w)}`;
  }

  function installHint() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
    let dismissed = false;
    try { dismissed = localStorage.getItem('trailprep.hideInstall') === '1'; } catch (e) { /* ignore */ }
    if (!ios || standalone || dismissed) return '';
    return `<div class="card info">${T('Install on your iPhone: tap <b>Share</b> then <b>Add to Home Screen</b>.')}
      <button class="link" data-action="hide-install">${T('Hide')}</button></div>`;
  }

  // first run from `from` onwards that is not logged yet
  function nextRun(from) {
    for (const w of plan.weeks) for (const d of w.days) {
      if (d.date < from) continue;
      const s = d.sessions.find(x => Plan.isRun(x) && !state.logs[x.id]);
      if (s) return s;
    }
    return null;
  }

  // ---------- views ----------
  function viewToday() {
    const p = state.profile, t = today();
    const daysLeft = D.diff(t, p.raceDate);
    const wi = Plan.weekIndexOf(plan, t);
    const w = plan.weeks[wi];
    let h = installHint();
    h += `<section class="hero">
      <div class="hero-count"><span class="big">${Math.max(0, daysLeft)}</span><span>${T('days to go')}</span></div>
      <div class="hero-race"><b>${esc(p.raceName)}</b><small>${fmtLong(p.raceDate)}<br>${p.distanceKm} km · ${p.elevationM} m D+ · ${T('goal')} ${fmtDur(p.goalMinutes)}</small></div>
    </section>`;
    if (wi < 0) {
      const first = plan.weeks[0];
      const fd = dayFor(t);
      h += `<div class="card info">${T('Your plan starts on <b>{d}</b>. Below is week 1.', { d: fmtLong(plan.start) })}</div>`;
      h += stravaLine();
      if (fd.football.length) h += `<h2>${T('Today')}</h2>${dayBody(fd)}`;
      h += `<h2>${T('Week {n}', { n: 1 })} · ${PHASES[first.phase].label}</h2>` + first.days.map(d =>
        `<div class="day"><div class="day-h"><span class="dname">${DAYS[d.wd]}</span><span class="ddate">${fmtShort(d.date)}</span></div><div class="day-b">${dayBody(d)}</div></div>`).join('');
    } else if (w) {
      const d = w.days.find(x => x.date === t);
      const tm = dayFor(D.add(t, 1));
      h += `<div class="phase-line"><span class="badge ph-${w.phase}">${PHASES[w.phase].label}</span> ${T('Week {n} of {N}', { n: w.index + 1, N: plan.weeks.length })}${w.recovery ? ` · <span class="badge rec">${T('Recovery week')}</span>` : ''}</div>`;
      h += stravaLine();
      h += `<h2>${T('Today')} <small>${fmtDay(t)}</small></h2>${dayBody(d)}`;
      h += `<h2>${T('Tomorrow')} <small>${fmtDay(tm.date)}</small></h2>${dayBody(tm)}`;
      const nr = nextRun(D.add(t, 2));
      if (nr && ![d, tm].some(x => x && x.sessions.some(s => Plan.isRun(s) && !state.logs[s.id]))) {
        h += `<h2>${T('Next run')} <small>${fmtDay(nr.date)}</small></h2>${sessionCard(nr)}`;
      }
      h += `<h2>${T('This week')}</h2>${weekSummary(w)}`;
    } else {
      h += `<div class="card">${T('Race done — congratulations! 🎉 Export your data from Settings to keep it.')}</div>`;
    }
    return h;
  }

  function overview(cur) {
    const max = Math.max(...plan.weeks.filter(w => w.phase !== 'race').map(w => w.plannedKm), 1);
    return `<div class="overview" role="list">${plan.weeks.map((w, i) => {
      const hgt = clamp(Math.round(w.plannedKm / max * 100), 6, 100);
      const match = w.days.some(d => d.hasMatch);
      return `<button role="listitem" class="ov ph-${w.phase}${i === ui.week ? ' sel' : ''}${i === cur ? ' now' : ''}" data-action="goto-week" data-i="${i}" aria-label="${T('Week {n}', { n: i + 1 })}, ${w.plannedKm} km${w.tuneUp ? ', ' + T('race') : ''}">
        <i style="height:${hgt}%"></i>${match ? '<b class="dot"></b>' : ''}${w.tuneUp ? '<b class="flag">▲</b>' : ''}</button>`;
    }).join('')}</div>
    <div class="ov-legend">${Object.keys(PHASES).map(k => `<span><i class="ph-${k}"></i>${PHASES[k].label}</span>`).join('')}<span><b class="dot"></b>${T('Match')}</span><span><b class="flag static">▲</b>${T('Prep race')}</span></div>`;
  }

  function viewPlan() {
    const N = plan.weeks.length, t = today();
    const cur = Plan.weekIndexOf(plan, t);
    if (ui.week == null) ui.week = clamp(cur, 0, N - 1);
    ui.week = clamp(ui.week, 0, N - 1);
    const w = plan.weeks[ui.week];
    const days = w.days.map(d => `<div class="day${d.date === t ? ' today' : ''}">
        <div class="day-h"><span class="dname">${DAYS[d.wd]}</span><span class="ddate">${fmtShort(d.date)}</span>
          ${d.overridden ? `<span class="edited">${T('edited')}</span>` : ''}
          <button class="icon" data-action="daymenu" data-date="${d.date}" aria-label="${T('Edit {d}', { d: DAYS_LONG[d.wd] })}">⋯</button></div>
        <div class="day-b">${dayBody(d)}</div></div>`).join('');
    return `${overview(cur)}
      <div class="weeknav">
        <button class="icon big" data-action="week-prev" ${ui.week === 0 ? 'disabled' : ''} aria-label="${T('Previous week')}">‹</button>
        <div class="weeknav-c"><b>${T('Week {n}', { n: w.index + 1 })}/${N}</b><span>${fmtShort(w.monday)} – ${fmtShort(D.add(w.monday, 6))}</span></div>
        <button class="icon big" data-action="week-next" ${ui.week === N - 1 ? 'disabled' : ''} aria-label="${T('Next week')}">›</button>
      </div>
      <div class="phase-line"><span class="badge ph-${w.phase}">${PHASES[w.phase].label}</span>${w.recovery ? `<span class="badge rec">${T('Recovery week')}</span>` : ''}
        ${cur !== ui.week && cur >= 0 && cur < N ? `<button class="link" data-action="week-today">${T('This week')}</button>` : ''}</div>
      <p class="muted small">${PHASES[w.phase].desc}</p>
      <div class="stats3">
        <div><b>${Math.round(w.plannedKm)} km</b><span>${T('running')}</span></div>
        <div><b>${w.longestMin ? fmtDur(w.longestMin) : '—'}</b><span>${T('longest')}</span></div>
        <div><b>${w.runLoad + w.footLoad}</b><span>${T('load')}</span></div>
      </div>
      ${warnings(w)}
      ${days}`;
  }

  function viewFootball() {
    const f = state.football, t = today();
    const trainChips = DAYS.map((d, i) => `<button class="chip${f.trainingWeekdays.includes(i) ? ' on' : ''}" data-action="toggle-train" data-wd="${i}">${d}</button>`).join('');
    let rows = [];
    if (f.matchMode === 'list') {
      rows = (f.matches || []).map(m => ({ date: m.date, label: m.label, time: m.time, kind: 'listed' }));
    } else {
      const set = new Map();
      let d = f.seasonStart;
      while (D.wd(d) !== f.matchWeekday) d = D.add(d, 1);
      for (; d <= f.seasonEnd; d = D.add(d, 7)) set.set(d, { date: d, label: (f.labels || {})[d] || '', kind: 'weekly', off: (f.noMatch || []).includes(d) });
      (f.matches || []).forEach(m => set.set(m.date, { date: m.date, label: m.label, time: m.time, kind: 'listed' }));
      rows = [...set.values()];
    }
    rows.sort((a, b) => a.date.localeCompare(b.date));
    const row = r => `<div class="mrow${r.off ? ' off' : ''}">
        <span class="mdate">${fmtDay(r.date)}${r.time ? '<small>' + esc(r.time) + '</small>' : ''}</span>
        <span class="mlabel">${r.off ? T('No match') : esc(r.label || T('Match'))}</span>
        ${r.kind === 'weekly'
          ? `<button class="chip${r.off ? '' : ' on'}" data-action="toggle-match" data-date="${r.date}">${r.off ? T('Off') : T('Match')}</button>`
          : `<button class="icon" data-action="del-match" data-date="${r.date}" aria-label="${T('Remove match')}">✕</button>`}
      </div>`;
    const upcoming = rows.filter(r => r.date >= D.add(t, -1));
    const past = rows.filter(r => r.date < D.add(t, -1));
    const fffPreview = ui.fff ? `<div class="card">
        <b>${T('{n} matches found', { n: ui.fff.length })}</b>
        ${ui.fff.map(m => `<div class="mrow"><span class="mdate">${fmtDay(m.date)}${m.time ? '<small>' + esc(m.time) + '</small>' : ''}</span><span class="mlabel">${esc(m.label)}</span></div>`).join('')}
        <div class="btns"><button class="primary" data-action="fff-replace">${T('Replace my match list')}</button><button data-action="fff-merge">${T('Add / update')}</button></div>
      </div>` : '';
    const daySel = (path, val) => `<select data-bind="${path}" data-kind="num">${DAYS_LONG.map((d, i) => `<option value="${i}" ${i === val ? 'selected' : ''}>${d}</option>`).join('')}</select>`;

    return `<h2>${T('Football')}</h2>
      <div class="card form">
        <label class="switch-row"><span>${T('Include football in my plan')}</span><input type="checkbox" data-bind="football.enabled" data-kind="bool" ${f.enabled ? 'checked' : ''}></label>
        <label>${T('Team')}<input data-bind="football.team" value="${esc(f.team)}"></label>
        <div class="grid2">
          <label>${T('Season start')}<input type="date" data-bind="football.seasonStart" value="${f.seasonStart}"></label>
          <label>${T('Season end')}<input type="date" data-bind="football.seasonEnd" value="${f.seasonEnd}"></label>
        </div>
        <div class="fieldlabel">${T('Training days')}</div><div class="chips">${trainChips}</div>
        <div class="grid2">
          <label>${T('Training (min)')}<input type="number" inputmode="numeric" data-bind="football.trainingMin" data-kind="num" value="${f.trainingMin}"></label>
          <label>${T('Match (min)')}<input type="number" inputmode="numeric" data-bind="football.matchMin" data-kind="num" value="${f.matchMin}"></label>
        </div>
        <label class="switch-row"><span>${T('Team run every week (running together, not football)')}</span><input type="checkbox" data-bind="football.teamRun" data-kind="bool" ${f.teamRun ? 'checked' : ''}></label>
        ${f.teamRun ? `<div class="grid2">
          <label>${T('Team run day')}${daySel('football.teamRunWeekday', f.teamRunWeekday)}</label>
          <label>${T('Team run (min)')}<input type="number" inputmode="numeric" data-bind="football.teamRunMin" data-kind="num" value="${f.teamRunMin}"></label>
        </div>
        <p class="small muted">${T('Fixed in the plan during the season, except on match days and on dates where training is cancelled. It counts in your running km.')}</p>` : ''}
        <label>${T('Match calendar')}
          <select data-bind="football.matchMode">
            <option value="list" ${f.matchMode === 'list' ? 'selected' : ''}>${T('Only the matches listed below')}</option>
            <option value="weekly" ${f.matchMode === 'weekly' ? 'selected' : ''}>${T('Every {d} of the season', { d: DAYS_LONG[f.matchWeekday] })}</option>
          </select></label>
        ${f.matchMode === 'weekly' ? `<label>${T('Usual match day')}${daySel('football.matchWeekday', f.matchWeekday)}</label>` : ''}
      </div>

      <h3>${T('Upcoming matches')} <small>${upcoming.filter(r => !r.off).length}</small></h3>
      <div class="card list">${upcoming.map(row).join('') || `<p class="muted">${T('No upcoming match.')}</p>`}</div>
      <div class="card form">
        <div class="fieldlabel">${T('Add a match (cup, rescheduled game…)')}</div>
        <div class="grid3">
          <input type="date" id="addMatchDate" aria-label="${T('Date')}">
          <input type="time" id="addMatchTime" aria-label="${T('Kick-off')}" value="15:00">
          <input id="addMatchLabel" placeholder="${T('vs / @ opponent')}" aria-label="${T('Opponent')}">
        </div>
        <button data-action="add-match">${T('Add match')}</button>
      </div>
      ${past.length ? `<details class="card"><summary>${T('Past matches ({n})', { n: past.length })}</summary>${past.map(row).join('')}</details>` : ''}

      <h3>${T('No training on')}</h3>
      <div class="card list">
        ${(f.noTraining || []).slice().sort().map(d => `<div class="mrow"><span class="mdate">${fmtDay(d)}</span><span class="mlabel">${T('No training')}</span><button class="icon" data-action="del-notrain" data-date="${d}" aria-label="${T('Remove')}">✕</button></div>`).join('') || `<p class="muted">${T('Training every week.')}</p>`}
        <div class="grid2 mt"><input type="date" id="noTrainDate" aria-label="${T('Date without training')}"><button data-action="add-notrain">${T('Add date')}</button></div>
      </div>

      <h3>${T('Import from the FFF website')}</h3>
      <div class="card form">
        <p class="small muted">${T('On fff.fr, open your team page → <i>Calendrier</i>, select the whole list, copy, and paste it here.')}</p>
        <label>${T('Your team as written by the FFF')}<input data-bind="football.teamKey" value="${esc(f.teamKey || '')}"></label>
        <textarea id="fffText" rows="5" placeholder="dim 13 déc 2026 - 15h00&#10;District 2 - Senior Journée 10&#10;ST JACUT ESP …"></textarea>
        <button data-action="fff-parse">${T('Read matches')}</button>
      </div>
      ${fffPreview}`;
  }

  function viewCoach() {
    const hist = state.coachHistory || [];
    const chips = ['I feel tired this week', 'Small injury / pain', 'Extra match', 'Holidays / travel', 'Busy week at work', 'Review my last weeks']
      .map(c => `<button class="chip" data-action="coach-chip">${T(c)}</button>`).join('');
    const prev = ui.coachParsed;
    let preview = '';
    if (prev && prev.error) preview = `<div class="warn">${esc(prev.error)}</div>`;
    else if (prev) {
      const ovs = Object.keys(prev.overrides || {}).sort().map(d => {
        const list = prev.overrides[d];
        return `<div class="mrow"><span class="mdate">${fmtDay(d)}</span><span class="mlabel">${list.length ? list.map(s => esc(s.title || s.type)).join(' + ') : T('Rest')}</span></div>`;
      }).join('');
      const fb = prev.football || {};
      const fbl = [
        ...(fb.addMatches || []).map(m => `<div class="mrow"><span class="mdate">${fmtDay(m.date)}</span><span class="mlabel">+ ${T('Match')} ${esc(m.label || '')}</span></div>`),
        ...(fb.removeMatches || []).map(d => `<div class="mrow"><span class="mdate">${fmtDay(d)}</span><span class="mlabel">− ${T('Match removed')}</span></div>`),
        ...(fb.noTraining || []).map(d => `<div class="mrow"><span class="mdate">${fmtDay(d)}</span><span class="mlabel">− ${T('No training')}</span></div>`),
      ].join('');
      preview = `<div class="card"><b>${T('Changes proposed')}</b>${prev.note ? `<p class="small">${esc(prev.note)}</p>` : ''}${ovs}${fbl}
        ${!ovs && !fbl ? `<p class="muted">${T('No change in this answer.')}</p>` : `<div class="btns"><button class="primary" data-action="coach-apply">${T('Apply to my plan')}</button></div>`}</div>`;
    }
    return `<h2>Coach <small>${T('with Claude')}</small></h2>
      <div class="card">
        <ol class="steps">
          <li>${T('Tell Claude what changed (fatigue, pain, extra match, holidays…).')}</li>
          <li>${T('<b>Copy prompt</b>, then paste it in the Claude app. It contains your profile, football, plan and recent logs.')}</li>
          <li>${T("Copy Claude's whole answer, paste it below, preview, apply.")}</li>
        </ol>
      </div>
      <div class="chips">${chips}</div>
      <label class="block">${T('What changed?')}<textarea id="coachMsg" rows="4" placeholder="${T('e.g. Cup match on Sunday 20 Dec. Left calf a bit sore since Tuesday.')}">${esc(ui.coachDraft)}</textarea></label>
      <div class="btns"><button class="primary" data-action="coach-copy">${T('Copy prompt')}</button><a class="button" href="https://claude.ai/new" target="_blank" rel="noopener">${T('Open Claude')}</a></div>
      <label class="block mt">${T("Claude's answer")}<textarea id="coachReply" rows="5" placeholder="${T('Paste the full answer here (it ends with a json block)')}">${esc(ui.coachReply)}</textarea></label>
      <div class="btns"><button data-action="coach-preview">${T('Preview changes')}</button></div>
      ${preview}
      ${hist.length ? `<h3>${T('History')}</h3><div class="card list">${hist.map((hh, i) => `<div class="mrow"><span class="mdate">${fmtDay(hh.at.slice(0, 10))}</span><span class="mlabel">${esc(hh.note || T('Changes applied'))}</span>${i === 0 ? `<button class="chip" data-action="coach-undo">${T('Undo')}</button>` : ''}</div>`).join('')}</div>` : ''}`;
  }

  function viewSettings() {
    const p = state.profile;
    const hm = m => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
    const inp = (label, path, val, kind, extra = '') => `<label>${label}<input data-bind="${path}" data-kind="${kind}" value="${esc(val)}" ${extra}></label>`;
    const lang = p.lang || 'auto';
    return `<h2>${T('Language')}</h2>
      <div class="card form">
        <label>${T('App language')}<select data-bind="profile.lang">
          <option value="auto" ${lang === 'auto' ? 'selected' : ''}>${T('Auto (iPhone language)')}</option>
          <option value="en" ${lang === 'en' ? 'selected' : ''}>English</option>
          <option value="fr" ${lang === 'fr' ? 'selected' : ''}>Français</option>
        </select></label>
      </div>
      <h2>${T('Race')}</h2>
      <div class="card form">
        ${inp(T('Race name'), 'profile.raceName', p.raceName, 'text')}
        <div class="grid2">
          ${inp(T('Race date'), 'profile.raceDate', p.raceDate, 'date', 'type="date"')}
          ${inp(T('Goal time (h:mm)'), 'profile.goalMinutes', hm(p.goalMinutes), 'hm', 'inputmode="numeric"')}
          ${inp(T('Distance (km)'), 'profile.distanceKm', p.distanceKm, 'num', 'type="number" inputmode="decimal"')}
          ${inp(T('Elevation (m D+)'), 'profile.elevationM', p.elevationM, 'num', 'type="number" inputmode="numeric"')}
        </div>
        <p class="small muted">${T('Goal pace {p}/km on average, aid stations included.', { p: fmtPace(Plan.racePaceSec(p)) })}</p>
      </div>
      <h2>${T('Preparation races')}</h2>
      <div class="card list">
        ${(p.races || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map(r => `<div class="mrow">
          <span class="mdate">${fmtDay(r.date)}</span>
          <span class="mlabel">${esc(r.name)}<br><small class="muted">${r.distanceKm} km${r.elevationM ? ' · ' + r.elevationM + ' m D+' : ''}</small></span>
          <button class="icon" data-action="del-race" data-date="${r.date}" aria-label="${T('Remove race')}">✕</button></div>`).join('') || `<p class="muted">${T('None yet.')}</p>`}
      </div>
      <div class="card form">
        <div class="fieldlabel">${T("Add a race — the plan lightens the days around it and uses it as that week's long run")}</div>
        <div class="grid2">
          <label>${T('Date')}<input type="date" id="raceDate"></label>
          <label>${T('Name')}<input id="raceName" placeholder="Trail des…"></label>
          <label>${T('Distance (km)')}<input type="number" inputmode="decimal" id="raceKm"></label>
          <label>${T('Elevation (m D+)')}<input type="number" inputmode="numeric" id="raceElev"></label>
        </div>
        <button data-action="add-race">${T('Add race')}</button>
      </div>
      <h2>${T('Me')}</h2>
      ${fitnessCard()}
      <div class="card form">
        <div class="grid2">
          ${inp(T('Plan start'), 'profile.startDate', p.startDate, 'date', 'type="date"')}
          ${inp(T('Easy pace (min:sec /km)'), 'profile.easyPaceSec', fmtPace(p.easyPaceSec), 'pace', 'inputmode="numeric"')}
          ${inp(T('Current km / week'), 'profile.currentWeeklyKm', p.currentWeeklyKm, 'num', 'type="number" inputmode="numeric"')}
          ${inp(T('Longest recent run (km)'), 'profile.longestRecentKm', p.longestRecentKm, 'num', 'type="number" inputmode="numeric"')}
        </div>
        <label>${T('Max running days / week')}
          <select data-bind="profile.runDaysMax" data-kind="num">${[3, 4, 5, 6].map(n => `<option ${n === p.runDaysMax ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <p class="small muted">${T('Long run: always on the weekend — Saturday, or Sunday when Sunday has no match.')}</p>
        ${inp(T('Max long run the day before / after a match (min)'), 'profile.maxWeekdayLongMin', p.maxWeekdayLongMin, 'num', 'type="number" inputmode="numeric"')}
        <label>${T('Fallback day if both weekend days are taken')}
          <select data-bind="profile.longRunWeekday" data-kind="num">${DAYS_LONG.slice(0, 5).map((d, i) => `<option value="${i}" ${i === p.longRunWeekday ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <label class="switch-row"><span>${T('Strength sessions')}</span><input type="checkbox" data-bind="profile.strength" data-kind="bool" ${p.strength ? 'checked' : ''}></label>
        <p class="small muted">${T('Plan: {w} weeks, peak ≈ {k} km/week, longest run ≈ {l}.', { w: plan.weeks.length, k: plan.peakKm, l: fmtDur(plan.lrPeak) })}</p>
      </div>
      <h2 id="strava">Strava</h2>
      ${stravaSettings()}
      <h2 id="calendar">${T('iPhone Calendar &amp; reminders')}</h2>
      ${calendarSettings()}
      <h2>${T('Data')}</h2>
      <div class="card form">
        <p class="small muted">${T('Everything is stored on this phone only. Export a backup from time to time.')}</p>
        <div class="btns"><button data-action="export">${T('Export backup')}</button>
          <label class="button">${T('Import backup')}<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>
        <div class="btns"><button data-action="clear-overrides">${T('Remove all plan edits ({n})', { n: Object.keys(state.overrides).length })}</button></div>
        <div class="btns"><button class="danger" data-action="reset">${T('Reset everything')}</button></div>
      </div>
      <p class="small muted center">TrailPrep · version ${APP_VERSION}</p>`;
  }

  function stravaSettings() {
    const s = state.strava || {};
    if (ui.stravaCode) {
      return `<div class="card warnbox">
        ${T('<b>Almost done.</b> Strava opened outside the TrailPrep app, so the connection must be finished inside it.')}
        <ol class="steps small"><li>${T('Copy this code:')}</li></ol>
        <div class="grid2"><input readonly value="${esc(ui.stravaCode)}" id="stravaCodeShow"><button data-action="copy-code">${T('Copy')}</button></div>
        <ol class="steps small" start="2"><li>${T('Open <b>TrailPrep from your home screen</b> → Settings → Strava → <i>Connection code</i>, paste it and tap <b>Finish connection</b> (within a few minutes).')}</li></ol>
      </div>`;
    }
    if (stravaConnected()) {
      const n = Object.keys(state.activities || {}).length;
      const linked = Object.values(state.activities || {}).filter(a => a.sessionId).length;
      return `<div class="card form">
        <div class="row"><b>${T('Connected')}${s.athlete ? ' — ' + esc(s.athlete) : ''}</b><span class="badge ok">on</span></div>
        <p class="small muted">${T('Last sync:')} ${s.lastSync ? new Date(s.lastSync).toLocaleString(loc(), { dateStyle: 'medium', timeStyle: 'short' }) : T('never')}.
          ${T('{n} activities imported, {l} matched to planned sessions.', { n, l: linked })}${s.lastError ? '<br><span class="err">' + T('Last error:') + ' ' + esc(s.lastError) + '</span>' : ''}</p>
        <p class="small muted">${T('Runs, football (record it as <i>Soccer</i> on the watch) and strength sessions are matched to the plan on the same day (or ±1 day for runs). Your manual logs are never overwritten. The app syncs when you open it.')}</p>
        <div class="btns"><button class="primary" data-action="strava-sync">${T('Sync now')}</button><button class="danger" data-action="strava-disconnect">${T('Disconnect')}</button></div>
      </div>`;
    }
    const site = location.origin + location.pathname;
    return `<div class="card form">
      <p class="small">${T('Connect once and your runs (Apple Watch, COROS, Suunto… anything that syncs to Strava) are logged automatically.')}</p>
      <ol class="steps small">
        <li>${T('On <a href="https://www.strava.com/settings/api" target="_blank" rel="noopener">strava.com/settings/api</a> create an application: name <b>TrailPrep</b>, category <b>Training</b>, website <b>{site}</b>, Authorization Callback Domain <b>{host}</b>.', { site: esc(site), host: esc(location.hostname) })}</li>
        <li>${T('Copy its <b>Client ID</b> and <b>Client Secret</b> here. They stay on this phone.')}</li>
        <li>${T('Tap <b>Connect with Strava</b> and allow access to your activities.')}</li>
      </ol>
      <label>Client ID<input data-bind="strava.clientId" value="${esc(s.clientId || '')}" inputmode="numeric" autocomplete="off"></label>
      <label>Client Secret<input type="password" data-bind="strava.clientSecret" value="${esc(s.clientSecret || '')}" autocomplete="off"></label>
      <button class="primary strava" data-action="strava-connect">${T('Connect with Strava')}</button>
      <details class="mt"><summary class="small">${T('Connection code (if Strava opened in Safari)')}</summary>
        <div class="grid2 mt"><input id="stravaCode" placeholder="${T('paste the code')}" autocomplete="off"><button data-action="strava-code">${T('Finish connection')}</button></div>
      </details>
    </div>`;
  }

  // ---------- fitness from Strava history ----------
  // Only complete weeks (Mon–Sun) before the current week are counted.
  const fitnessNow = () => Plan.fitness(state.activities, today());

  function applyFitness(fit) {
    const p = state.profile, s = fit && fit.suggest;
    if (!s) return false;
    p.currentWeeklyKm = s.currentWeeklyKm;
    p.longestRecentKm = s.longestRecentKm;
    if (s.easyPaceSec) p.easyPaceSec = s.easyPaceSec;
    p.levelFromStrava = today();
    return true;
  }

  // After the first history import: set the level automatically if the plan has not started yet
  // or the level still holds the placeholder values. Afterwards it is a button in Settings.
  function autoApplyFitness() {
    const p = state.profile;
    if (p.levelFromStrava) return false;
    const placeholders = p.currentWeeklyKm === 25 && p.longestRecentKm === 12 && p.easyPaceSec === 405;
    if (!(today() < plan.start || placeholders)) return false;
    const fit = fitnessNow();
    if (!fit || fit.totalRuns < 3) return false;
    return applyFitness(fit);
  }

  function fitnessCard() {
    const fit = fitnessNow();
    if (!fit) return stravaConnected() ? `<p class="small muted">${T('No Strava history yet — tap Sync now in the Strava section.')}</p>` : '';
    const p = state.profile, s = fit.suggest;
    const trend = T({ up: '↗ rising', down: '↘ falling', stable: '→ stable' }[fit.trend]);
    const months = Object.entries(fit.months).map(([m, km]) =>
      `${D.parse(m + '-01').toLocaleDateString(loc(), { month: 'short' })} ${Math.round(km)}`).join(' · ');
    const differs = s.currentWeeklyKm !== p.currentWeeklyKm || s.longestRecentKm !== p.longestRecentKm || (s.easyPaceSec && s.easyPaceSec !== p.easyPaceSec);
    return `<div class="card form">
      <div class="fieldlabel">${T('Fitness from Strava')} · ${fmtShort(fit.since)} → ${fmtShort(fit.until)}</div>
      <p class="small">${T('Running: <b>{a} km/week</b> over the last 4 weeks (12 weeks: {b})', { a: fit.avg4, b: fit.avg12 })} ${trend} · ${T('{n} runs/week', { n: fit.runsPerWeek4 })}<br>
        ${T('Longest run: <b>{a} km</b> in the last 8 weeks (since {d}: {b} km)', { a: fit.longest8, d: fmtShort(fit.since), b: fit.longestAll })}<br>
        ${T('Typical easy pace:')} <b>${fit.easyPaceSec ? fmtPace(fit.easyPaceSec) + '/km' : T('not enough runs')}</b> ${T('(adjusted for climbing)')}<br>
        ${T('Football: {n} sessions/week ({m} min)', { n: fit.footPerWeek4, m: fit.footMinPerWeek4 })}${fit.otherMinPerWeek4 ? ' · ' + T('other sports {m} min/week', { m: fit.otherMinPerWeek4 }) : ''}<br>
        ${T('Total: {n} runs, {k} km', { n: fit.totalRuns, k: Math.round(fit.totalRunKm) })}</p>
      <p class="small muted">${T('km per month:')} ${months}</p>
      ${differs ? `<button data-action="apply-fitness">${T('Use as my level: {k} km/week · longest {l} km', { k: s.currentWeeklyKm, l: s.longestRecentKm })}${s.easyPaceSec ? ' · ' + fmtPace(s.easyPaceSec) + '/km' : ''}</button>`
        : `<p class="small muted">${T('Your level below matches your Strava history')}${p.levelFromStrava ? ' (' + T('set {d}', { d: fmtShort(p.levelFromStrava) }) + ')' : ''}.</p>`}
    </div>`;
  }

  function fitnessPrompt() {
    const fit = fitnessNow();
    if (!fit) return '';
    return `\n- Fitness from Strava (${fit.since} → ${fit.until}): ${fit.avg4} km/week running over the last 4 weeks, ${fit.avg12} km/week over 12 weeks (trend ${fit.trend}), ${fit.runsPerWeek4} runs/week; longest run ${fit.longest8} km in the last 8 weeks (${fit.longestAll} km since ${fit.since}); typical easy pace ${fit.easyPaceSec ? fmtPace(fit.easyPaceSec) + '/km' : 'unknown'}; football ${fit.footPerWeek4} sessions/week (${fit.footMinPerWeek4} min); other sports ${fit.otherMinPerWeek4} min/week. Monthly running km: ${Object.entries(fit.months).map(([m, km]) => m + ' ' + Math.round(km)).join(', ')}.`;
  }

  // ---------- iPhone Calendar export ----------
  function calendarSettings() {
    const c = state.calendar;
    const sel = (path, val, opts) => `<select data-bind="${path}" data-kind="num">${opts.map(([v, l]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const chk = (path, val, label) => `<label class="switch-row"><span>${label}</span><input type="checkbox" data-bind="${path}" data-kind="bool" ${val ? 'checked' : ''}></label>`;
    return `<div class="card form">
      <p class="small">${T('Put your runs in the iPhone Calendar app. Each event contains the instructions, and the iPhone shows a <b>reminder pop-up</b> before it.')}</p>
      <div class="grid2">
        <label>${T('Weekday run time')}<input type="time" data-bind="calendar.weekdayTime" value="${esc(c.weekdayTime)}"></label>
        <label>${T('Weekend run time')}<input type="time" data-bind="calendar.weekendTime" value="${esc(c.weekendTime)}"></label>
      </div>
      <label>${T('Reminder')}${sel('calendar.alarmMin', c.alarmMin, [[0, T('None')], [30, T('30 min before')], [60, T('1 hour before')], [120, T('2 hours before')]])}</label>
      ${chk('calendar.evening', c.evening, T('Also remind me at 20:00 the evening before'))}
      ${chk('calendar.strength', c.strength, T('Include strength sessions'))}
      ${chk('calendar.football', c.football, T('Include football (training and matches)'))}
      <p class="small muted">${T('Reminders come from the Calendar app, so they work even when TrailPrep is closed.')}</p>

      <h3>${T('1. Automatic calendar (recommended)')}</h3>
      <p class="small">${T('A calendar on the iPhone that follows your plan and updates itself, without duplicates. One-time setup:')}</p>
      <ol class="steps small">
        <li>${T('Tap <b>Save the calendar file</b> → <b>Save to Files</b>. It contains the whole plan.')}</li>
        <li>${T('Upload <b>trailprep.ics</b> to your GitHub repository, next to index.html (on the iPhone: github.com in Safari → your repository → <b>Add file</b> → <b>Upload files</b> → pick it in Files → <b>Commit changes</b>).')}</li>
        <li>${T('Wait 2–3 minutes, tap <b>Check</b>, then <b>Subscribe</b> → <b>Subscribe</b>. In the next screen, turn <b>off</b> “Remove Alerts” to keep the reminders, then tap <b>Add</b>.')}</li>
      </ol>
      <div class="btns"><button class="primary" data-action="cal-sub-file">${T('Save the calendar file')}</button><button data-action="cal-check">${T('Check')}</button></div>
      ${ui.calStatus ? `<p class="small"><b>${esc(ui.calStatus)}</b></p>` : ''}
      <div class="btns"><a class="button primary" href="${esc(calendarUrl().replace(/^https?:/, 'webcal:'))}">${T('Subscribe')}</a></div>
      <p class="small muted">${T('If Subscribe does nothing: iPhone Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar, and paste this address:')}</p>
      <div class="grid2"><input readonly value="${esc(calendarUrl())}"><button data-action="copy-cal-url">${T('Copy')}</button></div>
      <p class="small muted">${T('When the plan changes, save and upload the file again: the iPhone updates the calendar by itself (Settings → Calendar → Accounts → Fetch sets how often). Note: the file is public — anyone who has the link can see your training plan.')}</p>

      <h3>${T('2. Quick: by e-mail')}</h3>
      <label>${T('Period')}${sel('calendar.weeks', c.weeks, [[4, T('Next 4 weeks')], [8, T('Next 8 weeks')], [0, T('Until the race')]])}</label>
      <ol class="steps small">
        <li>${T('Tap <b>Send the file</b> → <b>Mail</b> and send it to yourself.')}</li>
        <li>${T('Open the e-mail on the iPhone, tap the <b>trailprep.ics</b> attachment → <b>Add All</b>. Tip: first create a calendar named “TrailPrep” in the Calendar app and pick it.')}</li>
        <li>${T('If the plan changes, delete that calendar and do it again, otherwise you get duplicates.')}</li>
      </ol>
      <div class="btns"><button data-action="cal-share">${T('Send the file')}</button></div>
      ${c.lastExport ? `<p class="small muted">${T('Last export:')} ${fmtShort(c.lastExport)}.</p>` : ''}
    </div>`;
  }

  const calendarUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'trailprep.ics';
  const standalone = () => !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));

  // full plan (from the plan start to the race): stable content, for the subscribed calendar
  function subscriptionText() {
    return TrailCalendar.build(plan, state, Object.assign({}, state.calendar, { from: plan.start, weeks: 0, url: location.origin + location.pathname }), Plan).text;
  }
  const icsBody = t => t.replace(/\r?\n /g, '').split(/\r?\n/).filter(l => !/^DTSTAMP:/.test(l)).join('\n');

  async function shareIcs(text, title) {
    const file = new File([text], 'trailprep.ics', { type: 'text/calendar' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return true;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
    }
    if (standalone()) { toast(T('Sharing is not available here — open the app in Safari, or use the PC (Export / Import backup)')); return false; }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = 'trailprep.ics';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  }

  async function calendarCheck() {
    ui.calStatus = T('Checking…'); render(true);
    try {
      const r = await fetch(calendarUrl() + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.status === 404) ui.calStatus = T('trailprep.ics is not on your site yet (or GitHub is still publishing it).');
      else if (!r.ok) ui.calStatus = T('Could not check (error {s}).', { s: r.status });
      else ui.calStatus = icsBody(await r.text()) === icsBody(subscriptionText())
        ? T('✓ The file online is up to date. You can subscribe.')
        : T('The file online is not the current plan — save and upload it again.');
    } catch (e) { ui.calStatus = T('No connection — try again.'); }
    render(true);
  }

  function calendarFile() {
    const c = state.calendar;
    const from = today() > plan.start ? today() : plan.start;
    const res = TrailCalendar.build(plan, state, Object.assign({}, c, { from, url: location.origin + location.pathname }), Plan);
    if (!res.count) { toast(T('No sessions to export in this period')); return null; }
    c.lastExport = today(); persist();
    return res;
  }

  async function calendarShare() {
    const res = calendarFile();
    if (!res) return;
    if (await shareIcs(res.text, T('TrailPrep plan'))) toast(T('{n} sessions — tap "Add All"', { n: res.count }));
  }

  async function calendarSubscriptionFile() {
    const text = subscriptionText();
    state.calendar.lastExport = today(); persist();
    if (await shareIcs(text, 'trailprep.ics')) { ui.calStatus = ''; toast(T('Now upload trailprep.ics to GitHub')); }
  }

  // ---------- Strava sync ----------
  let syncing = false;
  async function syncStrava(manual) {
    if (!stravaConnected() || syncing) return;
    syncing = true;
    if (manual) toast(T('Syncing with Strava…'));
    if (ui.tab === 'today' || ui.tab === 'plan') render(true);   // show "syncing…"
    const cfg = state.strava;
    const before = new Set(Object.keys(state.logs).filter(id => state.logs[id].source === 'strava'));
    try {
      // full history once (from profile.historyFrom, default 1 July), then only the last few days
      const p = state.profile;
      const histFrom = D.valid(p.historyFrom) && p.historyFrom < plan.start ? p.historyFrom : D.add(plan.start, -14);
      const [hy, hm, hd] = histFrom.split('-').map(Number);
      const histEpoch = new Date(hy, hm - 1, hd).getTime() / 1000;
      const backfill = cfg.historyFrom !== histFrom || !cfg.lastSync;
      if (backfill && manual) toast(T('Importing your Strava history since {d}…', { d: fmtShort(histFrom) }));
      const after = backfill ? histEpoch : cfg.lastSync / 1000 - 3 * 86400;
      const acts = await Strava.fetchActivities(cfg, after);
      let added = 0;
      acts.forEach(a => {
        const old = state.activities[a.id];
        if (!old) added++;
        state.activities[a.id] = Object.assign({}, a, old && old.sessionId ? { sessionId: old.sessionId } : {});
      });
      const logged = Strava.matchAll(state, d => Plan.dayOf(plan, d), DAYS);
      cfg.lastSync = Date.now(); cfg.lastError = null; cfg.historyFrom = histFrom;
      const applied = backfill && autoApplyFitness();
      // sessions just filled from Strava (newest first), to tell the user which ones
      const filled = Object.keys(state.logs).filter(id => state.logs[id].source === 'strava' && !before.has(id)).sort().reverse();
      syncing = false;
      persist(); render(true);
      if (applied) toast(T('Your level was set from Strava: {k} km/week, longest {l} km', { k: p.currentWeeklyKm, l: p.longestRecentKm }));
      else if (filled.length && !backfill) toast(filledMessage(filled));
      else if (manual || added) toast(added ? T('{a} new activities · {l} sessions logged', { a: added, l: logged }) : T('Strava is up to date'));
    } catch (e) {
      cfg.lastError = e.message; syncing = false; persist();
      render(true);
      if (manual) toast(e.message);
    } finally { syncing = false; }
  }

  function filledMessage(ids) {
    const id = ids[0], lg = state.logs[id];
    const date = id.slice(0, 10), s = D.valid(date) ? findSession(date, id) : null;
    const what = [lg.distanceKm ? String(lg.distanceKm).replace('.', I18N.lang === 'fr' ? ',' : '.') + ' km' : '', lg.durationMin ? fmtDur(lg.durationMin) : ''].filter(Boolean).join(' · ');
    const name = s ? s.title : T('Session');
    const day = date === today() ? T('today') : D.valid(date) ? fmtDay(date) : '';
    if (ids.length === 1) return T('✓ {t} ({d}) filled from Strava: {w}', { t: name, d: day, w: what });
    return T('✓ {n} sessions filled from Strava, including {t} ({d})', { n: ids.length, t: name, d: day });
  }

  async function finishStravaConnect(code) {
    try {
      const t = await Strava.exchange(state.strava, code.trim());
      Object.assign(state.strava, t, { lastSync: null, lastError: null });
      persist(); ui.tab = 'settings'; render(true);
      toast(T('Strava connected'));
      syncStrava(true);
    } catch (e) { toast(e.message); }
  }

  async function handleStravaCallback() {
    const qp = new URLSearchParams(location.search);
    if (qp.get('state') !== 'trailprep') return;
    const code = qp.get('code'), scope = qp.get('scope') || '';
    try { history.replaceState(null, '', location.pathname + '#settings'); } catch (e) { /* ignore */ }
    ui.tab = 'settings';
    if (qp.get('error') || !code) { setTimeout(() => toast(T('Strava access was not granted')), 300); return; }
    if (!/activity:read/.test(scope)) { setTimeout(() => toast(T('Please allow access to your activities, then connect again')), 300); return; }
    if (!state.strava.clientId || !state.strava.clientSecret) { ui.stravaCode = code; return; }
    await finishStravaConnect(code);
  }

  function maybeAutoSync() {
    const s = state.strava || {};
    // every time the app is opened or comes back on screen (at most once a minute)
    if (stravaConnected() && (!s.lastSync || Date.now() - s.lastSync > 60 * 1000)) syncStrava(false);
  }

  function activitySheet(id) {
    const a = state.activities[id];
    if (!a) return;
    openSheet(`<span class="sess-type t-extra">Strava · ${esc(kindLabel(a))}</span>
      <h3>${esc(a.name)}</h3>
      <p class="muted">${fmtLong(a.date)} · ${esc(a.sport)}</p>
      <div class="stats3">
        <div><b>${a.movingMin ? fmtDur(a.movingMin) : '—'}</b><span>${T('moving time')}</span></div>
        <div><b>${a.distanceKm ? a.distanceKm + ' km' : '—'}</b><span>${T('distance')}</span></div>
        <div><b>${a.avgHr || (a.elevGain ? a.elevGain + ' m' : '—')}</b><span>${a.avgHr ? T('avg HR') : 'D+'}</span></div>
      </div>
      <p class="small muted">${T("Not in your plan, so it is counted as extra in the week's totals and shown to Claude in the Coach prompt.")}</p>`);
  }

  const VIEWS = { today: viewToday, plan: viewPlan, football: viewFootball, coach: viewCoach, settings: viewSettings };

  function render(keepScroll) {
    const y = window.scrollY;
    $('#main').innerHTML = (VIEWS[ui.tab] || viewToday)();
    document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === ui.tab));
    if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
    if (ui.tab === 'plan') {
      const sel = $('.overview .sel');
      if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }

  // ---------- bottom sheet ----------
  function openSheet(html) {
    $('#sheet-body').innerHTML = html;
    $('#sheet').classList.add('open');
    $('#sheet').setAttribute('aria-hidden', 'false');
  }
  function closeSheet() {
    $('#sheet').classList.remove('open');
    $('#sheet').setAttribute('aria-hidden', 'true');
  }

  function sessionSheet(date, id) {
    const s = findSession(date, id);
    if (!s) return;
    const log = state.logs[id] || {};
    const foot = !!(TYPES[s.type] || {}).football;
    const w = plan.weeks[Plan.weekIndexOf(plan, date)];
    const moveOpts = [];
    if (w) for (let i = -3; i <= 7; i++) {
      const d = D.add(date, i);
      if (i === 0 || !Plan.dayOf(plan, d)) continue;
      const dd = dayFor(d);
      moveOpts.push(`<option value="${d}">${fmtDay(d)}${dd.football.length ? ' (' + T('football') + ')' : ''}</option>`);
    }
    const rpe = log.rpe || s.rpe || 3;
    openSheet(`<span class="sess-type t-${esc(s.type)}">${esc((TYPES[s.type] || {}).label || s.type)}</span>
      <h3>${esc(s.title)}</h3>
      <p class="muted">${fmtLong(date)}</p>
      <div class="stats3">
        <div><b>${s.durationMin ? fmtDur(s.durationMin) : '—'}</b><span>${T('duration')}</span></div>
        <div><b>${s.distanceKm ? '~' + Math.round(s.distanceKm) + ' km' : '—'}</b><span>${T('distance')}</span></div>
        <div><b>${s.rpe || '—'}</b><span>${T('RPE target')}</span></div>
      </div>
      ${foot ? `<p class="details">${esc(s.details)}</p>` : guideHtml(s, w)}
      <h4>${T('Log it')}</h4>
      <form id="logform" class="form" data-id="${esc(id)}" data-date="${date}">
        <div class="seg">
          <label><input type="radio" name="status" value="done" ${log.status !== 'skipped' ? 'checked' : ''}><span>${T('Done')}</span></label>
          <label><input type="radio" name="status" value="skipped" ${log.status === 'skipped' ? 'checked' : ''}><span>${T('Skipped')}</span></label>
        </div>
        <div class="grid2">
          <label>${foot ? T('Minutes played') : T('Duration (min)')}<input type="number" inputmode="numeric" name="durationMin" value="${log.durationMin != null ? log.durationMin : s.durationMin}"></label>
          ${Plan.isRun(s) ? `<label>${T('Distance (km)')}<input type="number" inputmode="decimal" step="0.1" name="distanceKm" value="${log.distanceKm != null ? log.distanceKm : Math.round(s.distanceKm * 10) / 10}"></label>` : '<span></span>'}
        </div>
        <label>${T('Effort felt (RPE 1–10):')} <output id="rpeOut">${rpe}</output><input type="range" min="1" max="10" name="rpe" value="${rpe}"></label>
        <label>${T('Notes')}<textarea name="note" rows="2" placeholder="${T('Feeling, pain, weather…')}">${esc(log.note || '')}</textarea></label>
        <div class="btns"><button type="submit" class="primary">${T('Save')}</button>${log.status ? `<button type="button" data-action="unlog" data-id="${esc(id)}">${T('Clear log')}</button>` : ''}</div>
      </form>
      ${foot ? `<p class="small muted">${T('Football is fixed — edit matches in the Football tab.')}</p>`
        : s.fixed ? `<p class="small muted">${T('The team run is fixed — change its day or duration in the Football tab, or log it as skipped.')}</p>` : `
        <h4>${T('Change')}</h4>
        <div class="grid2"><select id="moveTo" aria-label="${T('Move to')}">${moveOpts.join('')}</select>
        <button data-action="move" data-id="${esc(id)}" data-date="${date}">${T('Move')}</button></div>
        <button class="danger mt" data-action="remove-session" data-id="${esc(id)}" data-date="${date}">${T('Remove this session')}</button>`}`);
  }

  function dayMenu(date) {
    const d = dayFor(date);
    openSheet(`<h3>${fmtLong(date)}</h3>
      <div class="menu">
        <button data-action="day-add" data-kind="easy" data-date="${date}">${T("+ Add an easy run (45')")}</button>
        <button data-action="day-add" data-kind="strength" data-date="${date}">${T('+ Add a strength session')}</button>
        <button data-action="day-add" data-kind="cross" data-date="${date}">${T('+ Add cross-training (bike / swim)')}</button>
        <button data-action="day-rest" data-date="${date}">${T('Make it a rest day')}</button>
        ${d.overridden ? `<button data-action="day-reset" data-date="${date}">${T('Reset to the generated plan')}</button>` : ''}
      </div>`);
  }

  // ---------- coach (Claude) ----------
  function buildPrompt(msg) {
    const p = state.profile, f = state.football, t = today();
    const wi = clamp(Plan.weekIndexOf(plan, t), 0, plan.weeks.length - 1);
    const weeks = plan.weeks.slice(wi, wi + 3).map(w => ({
      week: w.index + 1, phase: w.phase, recoveryWeek: w.recovery,
      days: w.days.map(d => ({
        date: d.date, day: DAYS[d.wd],
        football: d.football.map(e => e.title),
        sessions: d.sessions.map(s => ({ type: s.type, title: s.title, durationMin: s.durationMin, distanceKm: s.distanceKm, rpe: s.rpe })),
      })),
    }));
    const logs = [];
    for (let i = -21; i <= 0; i++) {
      const d = dayFor(D.add(t, i));
      [...d.football, ...d.sessions].forEach(s => {
        const l = state.logs[s.id];
        if (l) logs.push(`${d.date} ${s.title}: ${l.status}${l.status === 'done' ? `, ${l.durationMin} min${l.distanceKm ? ', ' + l.distanceKm + ' km' : ''}, RPE ${l.rpe}` : ''}${l.note ? ' — "' + l.note + '"' : ''}`);
      });
      extrasOn(d.date).forEach(a => logs.push(`${d.date} EXTRA (not planned, from Strava) ${a.sport} "${a.name}": ${a.movingMin} min${a.distanceKm ? ', ' + a.distanceKm + ' km' : ''}${a.elevGain ? ', ' + a.elevGain + ' m D+' : ''}${a.avgHr ? ', avg HR ' + a.avgHr : ''}`));
    }
    const matches = [];
    for (let i = 0; i < 70; i++) {
      const d = D.add(t, i), m = Plan.matchInfo(state, d);
      if (m) matches.push(`${d} (${DAYS[D.wd(d)]}) ${m.label}${m.time ? ' ' + m.time : ''}`);
    }
    const wNow = plan.weeks[wi];
    return `You are an experienced ultra-trail running coach. I use a training app called TrailPrep and I need you to adapt my plan.

## Me and my race
- Race: ${p.raceName} on ${p.raceDate} (${D.diff(t, p.raceDate)} days from today ${t}), ${p.distanceKm} km, ${p.elevationM} m D+, goal ${fmtDur(p.goalMinutes)}.
- Easy pace about ${fmtPace(p.easyPaceSec)}/km. Running volume when the plan started: ${p.currentWeeklyKm} km/week. Max ${p.runDaysMax} running days/week.${fitnessPrompt()}
- I also play football (${f.team}): training on ${(f.trainingWeekdays || []).map(i => DAYS_LONG[i]).join(', ') || 'no day'} (${f.trainingMin} min), matches ${f.matchMin} min. Football is fixed: plan the running around it.${f.teamRun ? ` Every ${DAYS_LONG[f.teamRunWeekday]} of the season I also run with the team (${f.teamRunMin} min, fixed, type "teamrun" in the plan — never put it in "overrides", it is kept automatically).` : ''}
- Current phase: ${wNow ? PHASES[wNow.phase].label + ' (week ' + (wNow.index + 1) + '/' + plan.weeks.length + ')' : '-'}.
- Preparation races: ${(p.races || []).map(r => `${r.date} ${r.name} (${r.distanceKm} km, ${r.elevationM || 0} m D+)`).join('; ') || 'none'}.

## My football matches in the next 10 weeks
${matches.join('\n') || 'none'}

## My plan for the next 3 weeks
\`\`\`json
${JSON.stringify(weeks)}
\`\`\`

## What I actually did (last 21 days)
${logs.join('\n') || 'Nothing logged.'}

## What changed / my request
${msg || '(nothing specific — review my plan and adjust if needed)'}

## How to answer
1. Explain your reasoning briefly (max 10 lines).
2. Then give exactly ONE \`\`\`json code block with this shape (include only what you change):
{
  "overrides": { "YYYY-MM-DD": [ { "type": "easy|recovery|long|b2b|quality|strength|shakeout|cross", "title": "Easy 40'", "durationMin": 40, "distanceKm": 6, "rpe": 3, "details": "what to do" } ] },
  "football": { "addMatches": [ { "date": "YYYY-MM-DD", "label": "vs Opponent", "time": "15:00" } ], "removeMatches": ["YYYY-MM-DD"], "noTraining": ["YYYY-MM-DD"] },
  "note": "one-line summary of the change"
}
Rules: an override replaces ALL running/strength sessions of that date; [] means rest day. Never put football in "overrides". Keep the long-term progression unless I ask otherwise. The long run is ALWAYS on the weekend: Saturday by default (even when there is a match on Sunday — then keep it easy and at most ${fmtDur(p.maxWeekdayLongMin)}), Sunday only if Sunday has no match.${I18N.lang === 'fr' ? '\n\nIMPORTANT: answer in French, and write the session titles and details of the JSON in French.' : ''}`;
  }

  function extractJson(text) {
    const fences = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(m => m[1]).reverse();
    for (const f of fences) { try { const o = JSON.parse(f); if (o && typeof o === 'object') return o; } catch (e) { /* try next */ } }
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(text.slice(a, b + 1));
    throw new Error(T('No JSON block found in the answer.'));
  }

  const ALLOWED = ['easy', 'recovery', 'long', 'b2b', 'quality', 'strength', 'shakeout', 'cross', 'race'];
  function validateCoach(obj) {
    const out = { overrides: {}, football: { addMatches: [], removeMatches: [], noTraining: [] }, note: '' };
    if (obj.overrides && typeof obj.overrides === 'object') {
      for (const [d, list] of Object.entries(obj.overrides)) {
        if (!D.valid(d)) throw new Error(T('Invalid date in overrides:') + ' ' + d);
        if (!Array.isArray(list)) throw new Error(T('Overrides for {d} must be a list.', { d }));
        out.overrides[d] = list.map(s => {
          if (!s || !ALLOWED.includes(s.type)) throw new Error(T('Unknown session type on {d}: {t}', { d, t: s && s.type }));
          return { type: s.type, title: String(s.title || TYPES[s.type].label).slice(0, 80), durationMin: clamp(+s.durationMin || 0, 0, 900),
            distanceKm: clamp(+s.distanceKm || 0, 0, 150), rpe: clamp(+s.rpe || 3, 1, 10), details: String(s.details || '').slice(0, 1200) };
        });
      }
    }
    const fb = obj.football || {};
    (fb.addMatches || []).forEach(m => { if (m && D.valid(m.date)) out.football.addMatches.push({ date: m.date, label: String(m.label || '').slice(0, 60), time: String(m.time || '').slice(0, 5) }); });
    (fb.removeMatches || []).forEach(d => { if (D.valid(d)) out.football.removeMatches.push(d); });
    (fb.noTraining || []).forEach(d => { if (D.valid(d)) out.football.noTraining.push(d); });
    out.note = String(obj.note || '').slice(0, 200);
    return out;
  }

  function applyCoach(c) {
    const snapshot = JSON.stringify({ overrides: state.overrides, football: state.football });
    Object.entries(c.overrides).forEach(([d, list]) => setDay(d, list));
    const f = state.football;
    c.football.addMatches.forEach(m => { f.matches = f.matches.filter(x => x.date !== m.date).concat([m]); f.noMatch = f.noMatch.filter(x => x !== m.date); });
    c.football.removeMatches.forEach(d => removeMatch(d));
    c.football.noTraining.forEach(d => { if (!f.noTraining.includes(d)) f.noTraining.push(d); });
    f.matches.sort((a, b) => a.date.localeCompare(b.date));
    state.coachHistory.unshift({ at: new Date().toISOString(), note: c.note, snapshot });
    state.coachHistory = state.coachHistory.slice(0, 20);
    persist();
  }

  function removeMatch(date) {
    const f = state.football;
    f.matches = f.matches.filter(m => m.date !== date);
    if (f.matchMode === 'weekly' && Plan.matchInfo(state, date) && !f.noMatch.includes(date)) f.noMatch.push(date);
  }

  // ---------- clipboard / files ----------
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* fall back */ }
    const ta = document.createElement('textarea');
    ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* ignore */ }
    ta.remove(); return ok;
  }

  async function exportData() {
    const copy = JSON.parse(JSON.stringify(state));
    if (copy.strava) ['clientSecret', 'accessToken', 'refreshToken', 'expiresAt'].forEach(k => delete copy.strava[k]);   // never put keys in a file
    const json = JSON.stringify(copy, null, 1);
    const name = `trailprep-backup-${today()}.json`;
    try {
      const file = new File([json], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: T('TrailPrep backup') }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- events ----------
  const actions = {
    'open': el => sessionSheet(el.dataset.date, el.dataset.id),
    'close-sheet': () => closeSheet(),
    'daymenu': el => dayMenu(el.dataset.date),
    'week-prev': () => { ui.week--; render(); },
    'week-next': () => { ui.week++; render(); },
    'week-today': () => { ui.week = null; render(); },
    'goto-week': el => { ui.week = +el.dataset.i; render(true); },
    'hide-install': () => { try { localStorage.setItem('trailprep.hideInstall', '1'); } catch (e) { /* ignore */ } render(true); },
    'unlog': el => { delete state.logs[el.dataset.id]; persist(); closeSheet(); render(true); },
    'move': el => {
      const to = $('#moveTo').value, from = el.dataset.date;
      const s = findSession(from, el.dataset.id);
      if (!s || !to) return;
      const fromList = dayFor(from).sessions.filter(x => x.id !== s.id);
      const toList = dayFor(to).sessions.concat([strip(s)]);
      const log = state.logs[s.id];
      setDay(from, fromList); setDay(to, toList);
      if (log) state.logs[to + '-o' + (toList.filter(x => !x.fixed).length - 1)] = log;
      persist(); closeSheet(); render(true);
      toast(T('Moved to {d}', { d: fmtDay(to) }) + (dayFor(to).football.length ? ' — ' + T('careful, football that day') : ''));
    },
    'remove-session': el => {
      const d = el.dataset.date;
      setDay(d, dayFor(d).sessions.filter(x => x.id !== el.dataset.id));
      persist(); closeSheet(); render(true);
    },
    'day-add': el => {
      const d = el.dataset.date, p = state.profile, k = el.dataset.kind;
      const s = k === 'easy' ? { type: 'easy', title: T('Easy {d}', { d: "45'" }), durationMin: 45, distanceKm: Math.round(45 * 60 / p.easyPaceSec * 10) / 10, rpe: 3, details: T('Conversational pace (RPE 3).') }
        : k === 'strength' ? { type: 'strength', title: T('Strength'), durationMin: 30, rpe: 5, details: T('Squats, split squats, single-leg deadlift, calf raises, core — 3 rounds.') }
        : { type: 'cross', title: T("Cross-training 45'"), durationMin: 45, rpe: 3, details: T('Bike, swim or elliptical, easy (RPE 3).') };
      setDay(d, dayFor(d).sessions.concat([s])); persist(); closeSheet(); render(true);
    },
    'day-rest': el => { setDay(el.dataset.date, []); persist(); closeSheet(); render(true); },
    'day-reset': el => { delete state.overrides[el.dataset.date]; persist(); closeSheet(); render(true); },

    'toggle-train': el => {
      const wd = +el.dataset.wd, f = state.football;
      f.trainingWeekdays = f.trainingWeekdays.includes(wd) ? f.trainingWeekdays.filter(x => x !== wd) : f.trainingWeekdays.concat([wd]).sort();
      persist(); render(true);
    },
    'toggle-match': el => {
      const d = el.dataset.date, f = state.football;
      f.noMatch = f.noMatch.includes(d) ? f.noMatch.filter(x => x !== d) : f.noMatch.concat([d]);
      persist(); render(true);
    },
    'del-match': el => { removeMatch(el.dataset.date); persist(); render(true); },
    'add-match': () => {
      const date = $('#addMatchDate').value, time = $('#addMatchTime').value, label = $('#addMatchLabel').value.trim();
      if (!D.valid(date)) return toast(T('Pick a date'));
      const f = state.football;
      f.matches = f.matches.filter(m => m.date !== date).concat([{ date, time, label }]).sort((a, b) => a.date.localeCompare(b.date));
      f.noMatch = f.noMatch.filter(x => x !== date);
      persist(); render(true); toast(T('Match added — plan updated'));
    },
    'del-notrain': el => { state.football.noTraining = state.football.noTraining.filter(d => d !== el.dataset.date); persist(); render(true); },
    'add-notrain': () => {
      const d = $('#noTrainDate').value;
      if (!D.valid(d)) return toast(T('Pick a date'));
      if (!state.football.noTraining.includes(d)) state.football.noTraining.push(d);
      persist(); render(true);
    },
    'fff-parse': () => {
      const res = FFF.parse($('#fffText').value, state.football.teamKey);
      ui.fff = res.length ? res : null;
      if (!res.length) toast(T('No match found in the pasted text'));
      render(true);
    },
    'fff-replace': () => {
      const f = state.football;
      f.matches = ui.fff.map(m => ({ date: m.date, label: m.label, time: m.time }));
      f.matchMode = 'list'; ui.fff = null; persist(); render(true); toast(T('Match list replaced — plan updated'));
    },
    'fff-merge': () => {
      const f = state.football;
      const map = new Map(f.matches.map(m => [m.date, m]));
      ui.fff.forEach(m => map.set(m.date, { date: m.date, label: m.label, time: m.time }));
      f.matches = [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
      ui.fff = null; persist(); render(true); toast(T('Matches added — plan updated'));
    },

    'coach-chip': el => {
      const ta = $('#coachMsg');
      ta.value = (ta.value ? ta.value.trim() + '\n' : '') + el.textContent + ': ';
      ui.coachDraft = ta.value; ta.focus();
    },
    'coach-copy': async () => {
      ui.coachDraft = $('#coachMsg').value;
      const ok = await copyText(buildPrompt(ui.coachDraft));
      toast(ok ? T('Prompt copied — paste it in Claude') : T('Copy failed — try again'));
    },
    'coach-preview': () => {
      ui.coachReply = $('#coachReply').value;
      try { ui.coachParsed = validateCoach(extractJson(ui.coachReply)); }
      catch (e) { ui.coachParsed = { error: T('Could not read the answer:') + ' ' + e.message }; }
      render(true);
    },
    'coach-apply': () => {
      if (!ui.coachParsed || ui.coachParsed.error) return;
      applyCoach(ui.coachParsed);
      ui.coachParsed = null; ui.coachReply = ''; ui.coachDraft = '';
      toast(T('Plan updated')); render(true);
    },
    'coach-undo': () => {
      const h = state.coachHistory.shift();
      if (!h) return;
      const snap = JSON.parse(h.snapshot);
      state.overrides = snap.overrides; state.football = snap.football;
      persist(); render(true); toast(T('Last change undone'));
    },

    'add-race': () => {
      const p = state.profile;
      const date = $('#raceDate').value, name = $('#raceName').value.trim() || 'Trail';
      const km = parseFloat(String($('#raceKm').value).replace(',', '.')), elev = parseFloat($('#raceElev').value) || 0;
      if (!D.valid(date)) return toast(T('Pick a date'));
      if (date >= p.raceDate) return toast(T('Must be before your main race'));
      if (!(km > 0)) return toast(T('Enter the distance'));
      if (D.diff(date, p.raceDate) < 21) toast(T('Less than 3 weeks before the main race — keep it easy'));
      p.races = (p.races || []).filter(r => r.date !== date).concat([{ date, name, distanceKm: km, elevationM: elev }]);
      persist(); render(true); toast(T('Race added — plan adapted'));
    },
    'del-race': el => {
      if (!confirm(T('Remove this race?'))) return;
      state.profile.races = (state.profile.races || []).filter(r => r.date !== el.dataset.date);
      persist(); render(true);
    },
    'open-act': el => activitySheet(el.dataset.act),
    'goto-settings': () => { ui.tab = 'settings'; render(); const s = $('#strava'); if (s) s.scrollIntoView(); },
    'strava-connect': () => {
      const s = state.strava;
      // read the fields directly in case the user did not leave them yet (change event not fired)
      const id = ($('[data-bind="strava.clientId"]') || {}).value, sec = ($('[data-bind="strava.clientSecret"]') || {}).value;
      if (id) s.clientId = id.trim();
      if (sec) s.clientSecret = sec.trim();
      if (!/^\d+$/.test(s.clientId || '') || !s.clientSecret) return toast(T('Enter your Client ID and Client Secret first'));
      persist();
      location.href = Strava.authUrl(s.clientId);
    },
    'strava-code': () => {
      const c = $('#stravaCode').value;
      if (!c.trim()) return toast(T('Paste the code first'));
      if (!state.strava.clientId || !state.strava.clientSecret) return toast(T('Enter your Client ID and Client Secret first'));
      finishStravaConnect(c);
    },
    'copy-code': async () => { toast(await copyText(ui.stravaCode) ? T('Code copied') : T('Copy failed — select it by hand')); },
    'strava-sync': () => syncStrava(true),
    'cal-share': () => calendarShare(),
    'cal-sub-file': () => calendarSubscriptionFile(),
    'cal-check': () => calendarCheck(),
    'copy-cal-url': async () => { toast(await copyText(calendarUrl()) ? T('Address copied') : T('Copy failed — select it by hand')); },
    'apply-fitness': () => {
      if (applyFitness(fitnessNow())) { persist(); render(true); toast(T('Level updated from Strava — plan recalculated')); }
    },
    'strava-disconnect': async () => {
      if (!confirm(T('Disconnect Strava? Imported activities and logs are kept.'))) return;
      await Strava.deauthorize(state.strava);
      ['accessToken', 'refreshToken', 'expiresAt', 'athlete', 'lastError'].forEach(k => delete state.strava[k]);
      persist(); render(true); toast(T('Strava disconnected'));
    },
    'export': () => exportData(),
    'clear-overrides': () => { if (confirm(T('Remove all manual and Claude edits from the plan?'))) { state.overrides = {}; persist(); render(true); } },
    'reset': () => { if (confirm(T('Delete ALL data (settings, logs, edits)? Export a backup first if needed.'))) { state = Plan.defaultState(); persist(); ui.week = null; render(); } },
  };

  document.addEventListener('click', e => {
    const tab = e.target.closest('.tabbar button');
    if (tab) {
      ui.tab = tab.dataset.tab; if (ui.tab === 'plan') ui.week = null;
      try { history.replaceState(null, '', '#' + ui.tab); } catch (err) { /* ignore */ }
      closeSheet(); render(); return;
    }
    const el = e.target.closest('[data-action]');
    if (el && actions[el.dataset.action]) { e.preventDefault(); actions[el.dataset.action](el); }
  });

  document.addEventListener('change', e => {
    const el = e.target;
    if (el.id === 'importFile' && el.files && el.files[0]) {
      el.files[0].text().then(txt => {
        try {
          const s = JSON.parse(txt);
          if (!s || s.version !== 1 || !s.profile) throw new Error(T('not a TrailPrep backup'));
          if (!confirm(T('Replace all current data with this backup?'))) return;
          const keep = state.strava || {};
          localStorage.setItem(KEY, txt); state = loadState();
          if (!state.strava.refreshToken && keep.refreshToken) {   // backups carry no Strava keys: keep the current connection
            ['clientId', 'clientSecret', 'accessToken', 'refreshToken', 'expiresAt', 'athlete'].forEach(k => { state.strava[k] = keep[k]; });
          }
          persist(); render(); toast(T('Backup imported'));
        } catch (err) { toast(T('Import failed:') + ' ' + err.message); }
      });
      return;
    }
    const path = el.dataset && el.dataset.bind;
    if (!path) return;
    const kind = el.dataset.kind || 'text';
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (kind === 'num') { v = parseFloat(String(v).replace(',', '.')); if (!isFinite(v)) return toast(T('Enter a number')); }
    if (kind === 'date' && !D.valid(v)) return toast(T('Invalid date'));
    if (kind === 'pace' || kind === 'hm') {
      const m = String(v).trim().match(/^(\d{1,2})[:h'.](\d{1,2})$/);
      if (!m) return toast(kind === 'pace' ? T('Use min:sec, e.g. 6:45') : T('Use h:mm, e.g. 10:00'));
      v = kind === 'pace' ? (+m[1]) * 60 + (+m[2]) : (+m[1]) * 60 + (+m[2]);
    }
    if (path === 'profile.raceDate' && v <= state.profile.startDate) return toast(T('Race date must be after the plan start'));
    if (path === 'profile.startDate' && v >= state.profile.raceDate) return toast(T('Plan start must be before the race'));
    if (path === 'profile.easyPaceSec' && (v < 180 || v > 900)) return toast(T('Easy pace looks wrong'));
    setPath(state, path, v);
    persist(); render(true);
  });

  document.addEventListener('input', e => {
    if (e.target.name === 'rpe') { const o = $('#rpeOut'); if (o) o.textContent = e.target.value; }
    if (e.target.id === 'coachMsg') ui.coachDraft = e.target.value;
    if (e.target.id === 'coachReply') ui.coachReply = e.target.value;
  });

  document.addEventListener('submit', e => {
    if (e.target.id !== 'logform') return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const id = e.target.dataset.id;
    state.logs[id] = {
      status: fd.get('status') || 'done',
      durationMin: +fd.get('durationMin') || 0,
      distanceKm: fd.get('distanceKm') != null ? (+String(fd.get('distanceKm')).replace(',', '.') || 0) : undefined,
      rpe: +fd.get('rpe') || 0,
      note: String(fd.get('note') || '').trim(),
      at: new Date().toISOString(),
    };
    persist(); closeSheet(); render(true); toast(T('Saved'));
  });

  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

  // re-render "today" when the app comes back to the foreground on a new day
  let lastDay = today();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (today() !== lastDay) { lastDay = today(); render(true); }
    maybeAutoSync();
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    // when a new version takes over, reload once so the new files are used right away
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then(reg => { document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }); })
      .catch(() => { /* offline mode unavailable */ });
  }

  const initTab = location.hash.slice(1);
  if (VIEWS[initTab]) ui.tab = initTab;
  render();
  handleStravaCallback().then(() => { render(true); maybeAutoSync(); });

  // test hook (used by test/tests.html only)
  window.__trailprep = { getState: () => state, syncStrava, dayFor };
})();
