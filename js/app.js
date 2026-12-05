/* TrailPrep — UI. Vanilla JS, data stored on the device (localStorage). */
(function () {
  'use strict';
  const { D, DAYS, DAYS_LONG, TYPES, PHASES, fmtDur, fmtPace } = Plan;
  const KEY = 'trailprep.v1';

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
  let state = loadState();
  let plan = Plan.generate(state);
  let storageOk = true;

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); storageOk = true; }
    catch (e) { if (storageOk) toast('Storage unavailable — changes will not be kept'); storageOk = false; }
    plan = Plan.generate(state);
  }

  const ui = { tab: 'today', week: null, fff: null, coachDraft: '', coachReply: '', coachParsed: null, stravaCode: null };

  // ---------- helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fmtShort = d => D.parse(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const fmtDay = d => D.parse(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtLong = d => D.parse(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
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
      h += `<h4>How to do it</h4><ol class="steps-guide">${g.steps.map(x => {
        const z = zByKey[x.effort];
        return `<li class="eff-${esc(x.effort)}"><div class="sg-h"><b>${esc(x.label)}</b><span>${esc(x.dur)}</span></div>
          ${z ? `<div class="sg-eff">${esc(z.name)}${z.rpe !== '—' ? ' · RPE ' + esc(z.rpe) : ''}${pace(z) ? ' · ' + pace(z) : ''}</div>` : ''}
          ${x.note ? `<div class="sg-note">${esc(x.note)}</div>` : ''}${x.rec ? `<div class="sg-rec">↺ ${esc(x.rec)}</div>` : ''}</li>`;
      }).join('')}</ol>`;
    }
    if (g.zones.length) {
      h += `<details class="mt"><summary class="small"><b>How should it feel?</b></summary><ul class="small feel">${g.zones.map(z =>
        `<li><b>${esc(z.name)}</b>${z.rpe !== '—' ? ' (RPE ' + esc(z.rpe) + ')' : ''}${pace(z) ? ' · ' + pace(z) : ''}: ${esc(z.feel)}</li>`).join('')}</ul>
        <p class="small muted">Paces come from your easy pace (${fmtPace(state.profile.easyPaceSec)}/km). On trail, hills or in the heat, go by feel, not by pace.</p></details>`;
    }
    if (g.why) h += `<p class="small"><b>Why:</b> ${esc(g.why)}</p>`;
    if (g.where) h += `<p class="small"><b>Where:</b> ${esc(g.where)}</p>`;
    if (g.bring) h += `<p class="small"><b>Bring:</b> ${esc(g.bring)}</p>`;
    if (g.fuel) {
      const f = g.fuel, li = a => a.map(t => `<li>${esc(t)}</li>`).join('');
      h += `<div class="card fuel"><div class="fieldlabel">Eating &amp; drinking · carbs ${esc(f.carbs)} · water ${esc(f.water)}</div>
        <b class="small">Before</b><ul class="small">${li(f.before)}</ul>
        <b class="small">During</b><ul class="small">${li(f.during)}</ul>
        <details><summary class="small">Food ideas (carbs)</summary><ul class="small">${li(f.examples)}</ul></details>
        <b class="small">After</b><ul class="small">${li(f.after)}</ul></div>`;
    }
    if (g.notes) h += `<details class="mt"${g.steps.length ? '' : ' open'}><summary class="small">Coach notes</summary><p class="details">${esc(g.notes)}</p></details>`;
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
  const KIND_LABEL = { run: 'Run', football: 'Football', strength: 'Strength', cross: 'Other sport' };

  function activityCard(a) {
    const meta = [a.movingMin ? fmtDur(a.movingMin) : '', a.distanceKm ? a.distanceKm + ' km' : '', a.elevGain ? a.elevGain + ' m D+' : ''].filter(Boolean).join(' · ');
    return `<button class="sess t-extra logged done" data-action="open-act" data-act="${esc(a.id)}">
      <span class="sess-type">Strava · ${esc(KIND_LABEL[a.kind] || a.sport)} · not planned</span>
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
    if (d.preRace) return 'Rest — race tomorrow. Prepare your kit, eat a bit more carbs.';
    if (d.postRace) return 'Rest or 20–30\' walk / easy spin — day after the race';
    if (d.preMatch) return 'Rest — match tomorrow';
    if (d.postMatch) return 'Rest or mobility — day after the match';
    return 'Rest';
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
      return `<div class="syncline">Log your runs automatically: <button class="link" data-action="goto-settings">connect Strava</button></div>`;
    }
    const when = s.lastSync ? new Date(s.lastSync).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'never';
    return `<div class="syncline">Strava · synced ${when}${s.lastError ? ' · <span class="err">' + esc(s.lastError) + '</span>' : ''}
      <button class="link" data-action="strava-sync">Sync</button></div>`;
  }

  function warnings(w) {
    return (w.warnings || []).map(t => `<div class="warn">${esc(t)}</div>`).join('');
  }

  function weekSummary(w) {
    const pr = weekProgress(w);
    const pct = w.plannedKm ? clamp(Math.round(pr.doneKm / w.plannedKm * 100), 0, 100) : 0;
    const total = w.runLoad + w.footLoad || 1;
    return `<div class="card">
      <div class="row"><span>Running</span><b>${pr.doneKm} / ${w.plannedKm} km</b></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="row mt"><span>Planned load <small class="muted">(min × RPE)</small></span><b>${w.runLoad + w.footLoad}</b></div>
      <div class="split"><i class="run" style="width:${Math.round(w.runLoad / total * 100)}%"></i><i class="foot" style="width:${Math.round(w.footLoad / total * 100)}%"></i></div>
      <div class="legend"><span><i class="run"></i>Running + strength ${w.runLoad}</span><span><i class="foot"></i>Football ${w.footLoad}</span></div>
    </div>${warnings(w)}`;
  }

  function installHint() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
    let dismissed = false;
    try { dismissed = localStorage.getItem('trailprep.hideInstall') === '1'; } catch (e) { /* ignore */ }
    if (!ios || standalone || dismissed) return '';
    return `<div class="card info">Install on your iPhone: tap <b>Share</b> <span aria-hidden="true">⎋</span> then <b>Add to Home Screen</b>.
      <button class="link" data-action="hide-install">Hide</button></div>`;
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
      <div class="hero-count"><span class="big">${Math.max(0, daysLeft)}</span><span>days to go</span></div>
      <div class="hero-race"><b>${esc(p.raceName)}</b><small>${fmtLong(p.raceDate)}<br>${p.distanceKm} km · ${p.elevationM} m D+ · goal ${fmtDur(p.goalMinutes)}</small></div>
    </section>`;
    if (wi < 0) {
      const first = plan.weeks[0];
      const fd = dayFor(t);
      h += `<div class="card info">Your plan starts on <b>${fmtLong(plan.start)}</b>. Below is week 1.</div>`;
      h += stravaLine();
      if (fd.football.length) h += `<h2>Today</h2>${dayBody(fd)}`;
      h += `<h2>Week 1 · ${PHASES[first.phase].label}</h2>` + first.days.map(d =>
        `<div class="day"><div class="day-h"><span class="dname">${DAYS[d.wd]}</span><span class="ddate">${fmtShort(d.date)}</span></div><div class="day-b">${dayBody(d)}</div></div>`).join('');
    } else if (w) {
      const d = w.days.find(x => x.date === t);
      const tm = dayFor(D.add(t, 1));
      h += `<div class="phase-line"><span class="badge ph-${w.phase}">${PHASES[w.phase].label}</span> Week ${w.index + 1} of ${plan.weeks.length}${w.recovery ? ' · <span class="badge rec">Recovery week</span>' : ''}</div>`;
      h += stravaLine();
      h += `<h2>Today <small>${fmtDay(t)}</small></h2>${dayBody(d)}`;
      h += `<h2>Tomorrow <small>${fmtDay(tm.date)}</small></h2>${dayBody(tm)}`;
      const nr = nextRun(D.add(t, 2));
      if (nr && ![d, tm].some(x => x && x.sessions.some(s => Plan.isRun(s) && !state.logs[s.id]))) {
        h += `<h2>Next run <small>${fmtDay(nr.date)}</small></h2>${sessionCard(nr)}`;
      }
      h += `<h2>This week</h2>${weekSummary(w)}`;
    } else {
      h += '<div class="card">Race done — congratulations! 🎉 Export your data from Settings to keep it.</div>';
    }
    return h;
  }

  function overview(cur) {
    const max = Math.max(...plan.weeks.filter(w => w.phase !== 'race').map(w => w.plannedKm), 1);
    return `<div class="overview" role="list">${plan.weeks.map((w, i) => {
      const hgt = clamp(Math.round(w.plannedKm / max * 100), 6, 100);
      const match = w.days.some(d => d.hasMatch);
      return `<button role="listitem" class="ov ph-${w.phase}${i === ui.week ? ' sel' : ''}${i === cur ? ' now' : ''}" data-action="goto-week" data-i="${i}" aria-label="Week ${i + 1}, ${w.plannedKm} km${w.tuneUp ? ', race' : ''}">
        <i style="height:${hgt}%"></i>${match ? '<b class="dot"></b>' : ''}${w.tuneUp ? '<b class="flag">▲</b>' : ''}</button>`;
    }).join('')}</div>
    <div class="ov-legend">${Object.keys(PHASES).map(k => `<span><i class="ph-${k}"></i>${PHASES[k].label}</span>`).join('')}<span><b class="dot"></b>Match</span><span><b class="flag static">▲</b>Prep race</span></div>`;
  }

  function viewPlan() {
    const N = plan.weeks.length, t = today();
    const cur = Plan.weekIndexOf(plan, t);
    if (ui.week == null) ui.week = clamp(cur, 0, N - 1);
    ui.week = clamp(ui.week, 0, N - 1);
    const w = plan.weeks[ui.week];
    const days = w.days.map(d => `<div class="day${d.date === t ? ' today' : ''}">
        <div class="day-h"><span class="dname">${DAYS[d.wd]}</span><span class="ddate">${fmtShort(d.date)}</span>
          ${d.overridden ? '<span class="edited">edited</span>' : ''}
          <button class="icon" data-action="daymenu" data-date="${d.date}" aria-label="Edit ${DAYS_LONG[d.wd]}">⋯</button></div>
        <div class="day-b">${dayBody(d)}</div></div>`).join('');
    return `${overview(cur)}
      <div class="weeknav">
        <button class="icon big" data-action="week-prev" ${ui.week === 0 ? 'disabled' : ''} aria-label="Previous week">‹</button>
        <div class="weeknav-c"><b>Week ${w.index + 1}/${N}</b><span>${fmtShort(w.monday)} – ${fmtShort(D.add(w.monday, 6))}</span></div>
        <button class="icon big" data-action="week-next" ${ui.week === N - 1 ? 'disabled' : ''} aria-label="Next week">›</button>
      </div>
      <div class="phase-line"><span class="badge ph-${w.phase}">${PHASES[w.phase].label}</span>${w.recovery ? '<span class="badge rec">Recovery week</span>' : ''}
        ${cur !== ui.week && cur >= 0 && cur < N ? '<button class="link" data-action="week-today">This week</button>' : ''}</div>
      <p class="muted small">${PHASES[w.phase].desc}</p>
      <div class="stats3">
        <div><b>${Math.round(w.plannedKm)} km</b><span>running</span></div>
        <div><b>${w.longestMin ? fmtDur(w.longestMin) : '—'}</b><span>longest</span></div>
        <div><b>${w.runLoad + w.footLoad}</b><span>load</span></div>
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
        <span class="mlabel">${r.off ? 'No match' : esc(r.label || 'Match')}</span>
        ${r.kind === 'weekly'
          ? `<button class="chip${r.off ? '' : ' on'}" data-action="toggle-match" data-date="${r.date}">${r.off ? 'Off' : 'Match'}</button>`
          : `<button class="icon" data-action="del-match" data-date="${r.date}" aria-label="Remove match">✕</button>`}
      </div>`;
    const upcoming = rows.filter(r => r.date >= D.add(t, -1));
    const past = rows.filter(r => r.date < D.add(t, -1));
    const fffPreview = ui.fff ? `<div class="card">
        <b>${ui.fff.length} matches found</b>
        ${ui.fff.map(m => `<div class="mrow"><span class="mdate">${fmtDay(m.date)}${m.time ? '<small>' + esc(m.time) + '</small>' : ''}</span><span class="mlabel">${esc(m.label)}</span></div>`).join('')}
        <div class="btns"><button class="primary" data-action="fff-replace">Replace my match list</button><button data-action="fff-merge">Add / update</button></div>
      </div>` : '';

    return `<h2>Football</h2>
      <div class="card form">
        <label class="switch-row"><span>Include football in my plan</span><input type="checkbox" data-bind="football.enabled" data-kind="bool" ${f.enabled ? 'checked' : ''}></label>
        <label>Team<input data-bind="football.team" value="${esc(f.team)}"></label>
        <div class="grid2">
          <label>Season start<input type="date" data-bind="football.seasonStart" value="${f.seasonStart}"></label>
          <label>Season end<input type="date" data-bind="football.seasonEnd" value="${f.seasonEnd}"></label>
        </div>
        <div class="fieldlabel">Training days</div><div class="chips">${trainChips}</div>
        <div class="grid2">
          <label>Training (min)<input type="number" inputmode="numeric" data-bind="football.trainingMin" data-kind="num" value="${f.trainingMin}"></label>
          <label>Match (min)<input type="number" inputmode="numeric" data-bind="football.matchMin" data-kind="num" value="${f.matchMin}"></label>
        </div>
        <label class="switch-row"><span>Team run every week (running together, not football)</span><input type="checkbox" data-bind="football.teamRun" data-kind="bool" ${f.teamRun ? 'checked' : ''}></label>
        ${f.teamRun ? `<div class="grid2">
          <label>Team run day<select data-bind="football.teamRunWeekday" data-kind="num">${DAYS_LONG.map((d, i) => `<option value="${i}" ${i === f.teamRunWeekday ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
          <label>Team run (min)<input type="number" inputmode="numeric" data-bind="football.teamRunMin" data-kind="num" value="${f.teamRunMin}"></label>
        </div>
        <p class="small muted">Fixed in the plan during the season, except on match days and on dates where training is cancelled. It counts in your running km.</p>` : ''}
        <label>Match calendar
          <select data-bind="football.matchMode">
            <option value="list" ${f.matchMode === 'list' ? 'selected' : ''}>Only the matches listed below</option>
            <option value="weekly" ${f.matchMode === 'weekly' ? 'selected' : ''}>Every ${DAYS_LONG[f.matchWeekday]} of the season</option>
          </select></label>
        ${f.matchMode === 'weekly' ? `<label>Usual match day<select data-bind="football.matchWeekday" data-kind="num">${DAYS_LONG.map((d, i) => `<option value="${i}" ${i === f.matchWeekday ? 'selected' : ''}>${d}</option>`).join('')}</select></label>` : ''}
      </div>

      <h3>Upcoming matches <small>${upcoming.filter(r => !r.off).length}</small></h3>
      <div class="card list">${upcoming.map(row).join('') || '<p class="muted">No upcoming match.</p>'}</div>
      <div class="card form">
        <div class="fieldlabel">Add a match (cup, rescheduled game…)</div>
        <div class="grid3">
          <input type="date" id="addMatchDate" aria-label="Date">
          <input type="time" id="addMatchTime" aria-label="Kick-off" value="15:00">
          <input id="addMatchLabel" placeholder="vs / @ opponent" aria-label="Opponent">
        </div>
        <button data-action="add-match">Add match</button>
      </div>
      ${past.length ? `<details class="card"><summary>Past matches (${past.length})</summary>${past.map(row).join('')}</details>` : ''}

      <h3>No training on</h3>
      <div class="card list">
        ${(f.noTraining || []).slice().sort().map(d => `<div class="mrow"><span class="mdate">${fmtDay(d)}</span><span class="mlabel">No training</span><button class="icon" data-action="del-notrain" data-date="${d}" aria-label="Remove">✕</button></div>`).join('') || '<p class="muted">Training every week.</p>'}
        <div class="grid2 mt"><input type="date" id="noTrainDate" aria-label="Date without training"><button data-action="add-notrain">Add date</button></div>
      </div>

      <h3>Import from the FFF website</h3>
      <div class="card form">
        <p class="small muted">On fff.fr, open your team page → <i>Calendrier</i>, select the whole list, copy, and paste it here.</p>
        <label>Your team as written by the FFF<input data-bind="football.teamKey" value="${esc(f.teamKey || '')}"></label>
        <textarea id="fffText" rows="5" placeholder="dim 13 déc 2026 - 15h00&#10;District 2 - Senior Journée 10&#10;ST JACUT ESP …"></textarea>
        <button data-action="fff-parse">Read matches</button>
      </div>
      ${fffPreview}`;
  }

  function viewCoach() {
    const hist = state.coachHistory || [];
    const chips = ['I feel tired this week', 'Small injury / pain', 'Extra match', 'Holidays / travel', 'Busy week at work', 'Review my last weeks']
      .map(c => `<button class="chip" data-action="coach-chip">${c}</button>`).join('');
    const prev = ui.coachParsed;
    let preview = '';
    if (prev && prev.error) preview = `<div class="warn">${esc(prev.error)}</div>`;
    else if (prev) {
      const ovs = Object.keys(prev.overrides || {}).sort().map(d => {
        const list = prev.overrides[d];
        return `<div class="mrow"><span class="mdate">${fmtDay(d)}</span><span class="mlabel">${list.length ? list.map(s => esc(s.title || s.type)).join(' + ') : 'Rest'}</span></div>`;
      }).join('');
      const fb = prev.football || {};
      const fbl = [
        ...(fb.addMatches || []).map(m => `<div class="mrow"><span class="mdate">${fmtDay(m.date)}</span><span class="mlabel">+ Match ${esc(m.label || '')}</span></div>`),
        ...(fb.removeMatches || []).map(d => `<div class="mrow"><span class="mdate">${fmtDay(d)}</span><span class="mlabel">− Match removed</span></div>`),
        ...(fb.noTraining || []).map(d => `<div class="mrow"><span class="mdate">${fmtDay(d)}</span><span class="mlabel">− No training</span></div>`),
      ].join('');
      preview = `<div class="card"><b>Changes proposed</b>${prev.note ? `<p class="small">${esc(prev.note)}</p>` : ''}${ovs}${fbl}
        ${!ovs && !fbl ? '<p class="muted">No change in this answer.</p>' : '<div class="btns"><button class="primary" data-action="coach-apply">Apply to my plan</button></div>'}</div>`;
    }
    return `<h2>Coach <small>with Claude</small></h2>
      <div class="card">
        <ol class="steps">
          <li>Tell Claude what changed (fatigue, pain, extra match, holidays…).</li>
          <li><b>Copy prompt</b>, then paste it in the Claude app. It contains your profile, football, plan and recent logs.</li>
          <li>Copy Claude's whole answer, paste it below, preview, apply.</li>
        </ol>
      </div>
      <div class="chips">${chips}</div>
      <label class="block">What changed?<textarea id="coachMsg" rows="4" placeholder="e.g. Cup match on Sunday 20 Dec. Left calf a bit sore since Tuesday.">${esc(ui.coachDraft)}</textarea></label>
      <div class="btns"><button class="primary" data-action="coach-copy">Copy prompt</button><a class="button" href="https://claude.ai/new" target="_blank" rel="noopener">Open Claude</a></div>
      <label class="block mt">Claude's answer<textarea id="coachReply" rows="5" placeholder="Paste the full answer here (it ends with a json block)">${esc(ui.coachReply)}</textarea></label>
      <div class="btns"><button data-action="coach-preview">Preview changes</button></div>
      ${preview}
      ${hist.length ? `<h3>History</h3><div class="card list">${hist.map((hh, i) => `<div class="mrow"><span class="mdate">${fmtDay(hh.at.slice(0, 10))}</span><span class="mlabel">${esc(hh.note || 'Changes applied')}</span>${i === 0 ? '<button class="chip" data-action="coach-undo">Undo</button>' : ''}</div>`).join('')}</div>` : ''}`;
  }

  function viewSettings() {
    const p = state.profile;
    const hm = m => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
    const inp = (label, path, val, kind, extra = '') => `<label>${label}<input data-bind="${path}" data-kind="${kind}" value="${esc(val)}" ${extra}></label>`;
    return `<h2>Race</h2>
      <div class="card form">
        ${inp('Race name', 'profile.raceName', p.raceName, 'text')}
        <div class="grid2">
          ${inp('Race date', 'profile.raceDate', p.raceDate, 'date', 'type="date"')}
          ${inp('Goal time (h:mm)', 'profile.goalMinutes', hm(p.goalMinutes), 'hm', 'inputmode="numeric"')}
          ${inp('Distance (km)', 'profile.distanceKm', p.distanceKm, 'num', 'type="number" inputmode="decimal"')}
          ${inp('Elevation (m D+)', 'profile.elevationM', p.elevationM, 'num', 'type="number" inputmode="numeric"')}
        </div>
        <p class="small muted">Goal pace ${fmtPace(Plan.racePaceSec(p))}/km on average, aid stations included.</p>
      </div>
      <h2>Preparation races</h2>
      <div class="card list">
        ${(p.races || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map(r => `<div class="mrow">
          <span class="mdate">${fmtDay(r.date)}</span>
          <span class="mlabel">${esc(r.name)}<br><small class="muted">${r.distanceKm} km${r.elevationM ? ' · ' + r.elevationM + ' m D+' : ''}</small></span>
          <button class="icon" data-action="del-race" data-date="${r.date}" aria-label="Remove race">✕</button></div>`).join('') || '<p class="muted">None yet.</p>'}
      </div>
      <div class="card form">
        <div class="fieldlabel">Add a race — the plan lightens the days around it and uses it as that week's long run</div>
        <div class="grid2">
          <label>Date<input type="date" id="raceDate"></label>
          <label>Name<input id="raceName" placeholder="Trail des…"></label>
          <label>Distance (km)<input type="number" inputmode="decimal" id="raceKm"></label>
          <label>Elevation (m D+)<input type="number" inputmode="numeric" id="raceElev"></label>
        </div>
        <button data-action="add-race">Add race</button>
      </div>
      <h2>Me</h2>
      ${fitnessCard()}
      <div class="card form">
        <div class="grid2">
          ${inp('Plan start', 'profile.startDate', p.startDate, 'date', 'type="date"')}
          ${inp('Easy pace (min:sec /km)', 'profile.easyPaceSec', fmtPace(p.easyPaceSec), 'pace', 'inputmode="numeric"')}
          ${inp('Current km / week', 'profile.currentWeeklyKm', p.currentWeeklyKm, 'num', 'type="number" inputmode="numeric"')}
          ${inp('Longest recent run (km)', 'profile.longestRecentKm', p.longestRecentKm, 'num', 'type="number" inputmode="numeric"')}
        </div>
        <label>Max running days / week
          <select data-bind="profile.runDaysMax" data-kind="num">${[3, 4, 5, 6].map(n => `<option ${n === p.runDaysMax ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <p class="small muted">Long run: always on the weekend — Saturday, or Sunday when Sunday has no match.</p>
        ${inp('Max long run the day before / after a match (min)', 'profile.maxWeekdayLongMin', p.maxWeekdayLongMin, 'num', 'type="number" inputmode="numeric"')}
        <label>Fallback day if both weekend days are taken
          <select data-bind="profile.longRunWeekday" data-kind="num">${DAYS_LONG.slice(0, 5).map((d, i) => `<option value="${i}" ${i === p.longRunWeekday ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <label class="switch-row"><span>Strength sessions</span><input type="checkbox" data-bind="profile.strength" data-kind="bool" ${p.strength ? 'checked' : ''}></label>
        <p class="small muted">Plan: ${plan.weeks.length} weeks, peak ≈ ${plan.peakKm} km/week, longest run ≈ ${fmtDur(plan.lrPeak)}.</p>
      </div>
      <h2 id="strava">Strava</h2>
      ${stravaSettings()}
      <h2 id="calendar">iPhone Calendar &amp; reminders</h2>
      ${calendarSettings()}
      <h2>Data</h2>
      <div class="card form">
        <p class="small muted">Everything is stored on this phone only. Export a backup from time to time.</p>
        <div class="btns"><button data-action="export">Export backup</button>
          <label class="button">Import backup<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>
        <div class="btns"><button data-action="clear-overrides">Remove all plan edits (${Object.keys(state.overrides).length})</button></div>
        <div class="btns"><button class="danger" data-action="reset">Reset everything</button></div>
      </div>
      <p class="small muted center">TrailPrep · plan engine v1</p>`;
  }

  function stravaSettings() {
    const s = state.strava || {};
    if (ui.stravaCode) {
      return `<div class="card warnbox">
        <b>Almost done.</b> Strava opened outside the TrailPrep app, so the connection must be finished inside it.
        <ol class="steps small"><li>Copy this code:</li></ol>
        <div class="grid2"><input readonly value="${esc(ui.stravaCode)}" id="stravaCodeShow"><button data-action="copy-code">Copy</button></div>
        <ol class="steps small" start="2"><li>Open <b>TrailPrep from your home screen</b> → Settings → Strava → <i>Connection code</i>, paste it and tap <b>Finish connection</b> (within a few minutes).</li></ol>
      </div>`;
    }
    if (stravaConnected()) {
      const n = Object.keys(state.activities || {}).length;
      const linked = Object.values(state.activities || {}).filter(a => a.sessionId).length;
      return `<div class="card form">
        <div class="row"><b>Connected${s.athlete ? ' — ' + esc(s.athlete) : ''}</b><span class="badge ok">on</span></div>
        <p class="small muted">Last sync: ${s.lastSync ? new Date(s.lastSync).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'never'}.
          ${n} activities imported, ${linked} matched to planned sessions.${s.lastError ? '<br><span class="err">Last error: ' + esc(s.lastError) + '</span>' : ''}</p>
        <p class="small muted">Runs, football (record it as <i>Soccer</i> on the watch) and strength sessions are matched to the plan on the same day (or ±1 day for runs). Your manual logs are never overwritten. The app syncs when you open it.</p>
        <div class="btns"><button class="primary" data-action="strava-sync">Sync now</button><button class="danger" data-action="strava-disconnect">Disconnect</button></div>
      </div>`;
    }
    const site = location.origin + location.pathname;
    return `<div class="card form">
      <p class="small">Connect once and your runs (Apple Watch, COROS, Suunto… anything that syncs to Strava) are logged automatically.</p>
      <ol class="steps small">
        <li>On <a href="https://www.strava.com/settings/api" target="_blank" rel="noopener">strava.com/settings/api</a> create an application:
          name <b>TrailPrep</b>, category <b>Training</b>, website <b>${esc(site)}</b>,
          Authorization Callback Domain <b>${esc(location.hostname)}</b>.</li>
        <li>Copy its <b>Client ID</b> and <b>Client Secret</b> here. They stay on this phone.</li>
        <li>Tap <b>Connect with Strava</b> and allow access to your activities.</li>
      </ol>
      <label>Client ID<input data-bind="strava.clientId" value="${esc(s.clientId || '')}" inputmode="numeric" autocomplete="off"></label>
      <label>Client Secret<input type="password" data-bind="strava.clientSecret" value="${esc(s.clientSecret || '')}" autocomplete="off"></label>
      <button class="primary strava" data-action="strava-connect">Connect with Strava</button>
      <details class="mt"><summary class="small">Connection code (if Strava opened in Safari)</summary>
        <div class="grid2 mt"><input id="stravaCode" placeholder="paste the code" autocomplete="off"><button data-action="strava-code">Finish connection</button></div>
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
    if (!fit) return stravaConnected() ? '<p class="small muted">No Strava history yet — tap Sync now in the Strava section.</p>' : '';
    const p = state.profile, s = fit.suggest;
    const trend = { up: '↗ rising', down: '↘ falling', stable: '→ stable' }[fit.trend];
    const months = Object.entries(fit.months).map(([m, km]) =>
      `${D.parse(m + '-01').toLocaleDateString('en-GB', { month: 'short' })} ${Math.round(km)}`).join(' · ');
    const differs = s.currentWeeklyKm !== p.currentWeeklyKm || s.longestRecentKm !== p.longestRecentKm || (s.easyPaceSec && s.easyPaceSec !== p.easyPaceSec);
    return `<div class="card form">
      <div class="fieldlabel">Fitness from Strava · ${fmtShort(fit.since)} → ${fmtShort(fit.until)}</div>
      <p class="small">Running: <b>${fit.avg4} km/week</b> over the last 4 weeks (12 weeks: ${fit.avg12}) ${trend} · ${fit.runsPerWeek4} runs/week<br>
        Longest run: <b>${fit.longest8} km</b> in the last 8 weeks (since ${fmtShort(fit.since)}: ${fit.longestAll} km)<br>
        Typical easy pace: <b>${fit.easyPaceSec ? fmtPace(fit.easyPaceSec) + '/km' : 'not enough runs'}</b> (adjusted for climbing)<br>
        Football: ${fit.footPerWeek4} sessions/week (${fit.footMinPerWeek4} min)${fit.otherMinPerWeek4 ? ` · other sports ${fit.otherMinPerWeek4} min/week` : ''}<br>
        Total: ${fit.totalRuns} runs, ${Math.round(fit.totalRunKm)} km</p>
      <p class="small muted">km per month: ${months}</p>
      ${differs ? `<button data-action="apply-fitness">Use as my level: ${s.currentWeeklyKm} km/week · longest ${s.longestRecentKm} km${s.easyPaceSec ? ' · ' + fmtPace(s.easyPaceSec) + '/km' : ''}</button>`
        : `<p class="small muted">Your level below matches your Strava history${p.levelFromStrava ? ' (set ' + fmtShort(p.levelFromStrava) + ')' : ''}.</p>`}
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
      <p class="small">Put your runs in the iPhone Calendar app. Each event contains the instructions, and the iPhone shows a <b>reminder pop-up</b> before it.</p>
      <div class="grid2">
        <label>Weekday run time<input type="time" data-bind="calendar.weekdayTime" value="${esc(c.weekdayTime)}"></label>
        <label>Weekend run time<input type="time" data-bind="calendar.weekendTime" value="${esc(c.weekendTime)}"></label>
      </div>
      <label>Reminder${sel('calendar.alarmMin', c.alarmMin, [[0, 'None'], [30, '30 min before'], [60, '1 hour before'], [120, '2 hours before']])}</label>
      ${chk('calendar.evening', c.evening, 'Also remind me at 20:00 the evening before')}
      ${chk('calendar.strength', c.strength, 'Include strength sessions')}
      ${chk('calendar.football', c.football, 'Include football (training and matches)')}
      <label>Period${sel('calendar.weeks', c.weeks, [[4, 'Next 4 weeks'], [8, 'Next 8 weeks'], [0, 'Until the race']])}</label>
      <div class="btns"><button class="primary" data-action="cal-open">Add to iPhone Calendar</button><button data-action="cal-share">Share .ics file</button></div>
      ${c.lastExport ? `<p class="small muted">Last export: ${fmtShort(c.lastExport)}.</p>` : ''}
      <details><summary class="small">How it works</summary><ol class="steps small">
        <li>Tap <b>Add to iPhone Calendar</b>. iOS shows the list of events: tap <b>Add All</b> and pick a calendar. Tip: first create a calendar named "TrailPrep" in the Calendar app.</li>
        <li>If nothing happens, tap <b>Share .ics file</b> → <b>Save to Files</b>, then open the file in the Files app and tap <b>Add All</b>.</li>
        <li>Reminders come from the Calendar app, so they work even when TrailPrep is closed.</li>
        <li>When the plan changes (edits, Claude, new matches), export again. To avoid duplicates, delete the "TrailPrep" calendar first (Calendar → Calendars → ⓘ → Delete), recreate it, then add the events again.</li>
      </ol></details>
    </div>`;
  }

  function calendarFile() {
    const c = state.calendar;
    const from = today() > plan.start ? today() : plan.start;
    const res = TrailCalendar.build(plan, state, Object.assign({}, c, { from, url: location.origin + location.pathname }), Plan);
    if (!res.count) { toast('No sessions to export in this period'); return null; }
    c.lastExport = today(); persist();
    return res;
  }

  function calendarOpen() {
    const res = calendarFile();
    if (!res) return;
    // iOS Safari opens text/calendar content in the "Add events" sheet
    const a = document.createElement('a');
    a.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(res.text);
    a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    toast(`${res.count} sessions — tap "Add All"`);
  }

  async function calendarShare() {
    const res = calendarFile();
    if (!res) return;
    const file = new File([res.text], 'trailprep.ics', { type: 'text/calendar' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'TrailPrep plan' });
        return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = 'trailprep.ics';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // ---------- Strava sync ----------
  let syncing = false;
  async function syncStrava(manual) {
    if (!stravaConnected() || syncing) return;
    syncing = true;
    if (manual) toast('Syncing with Strava…');
    const cfg = state.strava;
    try {
      // full history once (from profile.historyFrom, default 1 July), then only the last few days
      const p = state.profile;
      const histFrom = D.valid(p.historyFrom) && p.historyFrom < plan.start ? p.historyFrom : D.add(plan.start, -14);
      const [hy, hm, hd] = histFrom.split('-').map(Number);
      const histEpoch = new Date(hy, hm - 1, hd).getTime() / 1000;
      const backfill = cfg.historyFrom !== histFrom || !cfg.lastSync;
      if (backfill && manual) toast('Importing your Strava history since ' + fmtShort(histFrom) + '…');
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
      persist(); render(true);
      if (applied) toast('Your level was set from Strava: ' + p.currentWeeklyKm + ' km/week, longest ' + p.longestRecentKm + ' km');
      else if (manual || added) toast(added ? `${added} new activit${added > 1 ? 'ies' : 'y'} · ${logged} session${logged === 1 ? '' : 's'} logged` : 'Strava is up to date');
    } catch (e) {
      cfg.lastError = e.message; persist();
      if (manual) { toast(e.message); render(true); }
    } finally { syncing = false; }
  }

  async function finishStravaConnect(code) {
    try {
      const t = await Strava.exchange(state.strava, code.trim());
      Object.assign(state.strava, t, { lastSync: null, lastError: null });
      persist(); ui.tab = 'settings'; render(true);
      toast('Strava connected');
      syncStrava(true);
    } catch (e) { toast(e.message); }
  }

  async function handleStravaCallback() {
    const qp = new URLSearchParams(location.search);
    if (qp.get('state') !== 'trailprep') return;
    const code = qp.get('code'), scope = qp.get('scope') || '';
    try { history.replaceState(null, '', location.pathname + '#settings'); } catch (e) { /* ignore */ }
    ui.tab = 'settings';
    if (qp.get('error') || !code) { setTimeout(() => toast('Strava access was not granted'), 300); return; }
    if (!/activity:read/.test(scope)) { setTimeout(() => toast('Please allow access to your activities, then connect again'), 300); return; }
    if (!state.strava.clientId || !state.strava.clientSecret) { ui.stravaCode = code; return; }
    await finishStravaConnect(code);
  }

  function maybeAutoSync() {
    const s = state.strava || {};
    if (stravaConnected() && (!s.lastSync || Date.now() - s.lastSync > 30 * 60 * 1000)) syncStrava(false);
  }

  function activitySheet(id) {
    const a = state.activities[id];
    if (!a) return;
    openSheet(`<span class="sess-type t-extra">Strava · ${esc(KIND_LABEL[a.kind] || a.sport)}</span>
      <h3>${esc(a.name)}</h3>
      <p class="muted">${fmtLong(a.date)} · ${esc(a.sport)}</p>
      <div class="stats3">
        <div><b>${a.movingMin ? fmtDur(a.movingMin) : '—'}</b><span>moving time</span></div>
        <div><b>${a.distanceKm ? a.distanceKm + ' km' : '—'}</b><span>distance</span></div>
        <div><b>${a.avgHr || (a.elevGain ? a.elevGain + ' m' : '—')}</b><span>${a.avgHr ? 'avg HR' : 'D+'}</span></div>
      </div>
      <p class="small muted">Not in your plan, so it is counted as extra in the week's totals and shown to Claude in the Coach prompt.</p>`);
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
      moveOpts.push(`<option value="${d}">${fmtDay(d)}${dd.football.length ? ' (football)' : ''}</option>`);
    }
    const rpe = log.rpe || s.rpe || 3;
    openSheet(`<span class="sess-type t-${esc(s.type)}">${esc((TYPES[s.type] || {}).label || s.type)}</span>
      <h3>${esc(s.title)}</h3>
      <p class="muted">${fmtLong(date)}</p>
      <div class="stats3">
        <div><b>${s.durationMin ? fmtDur(s.durationMin) : '—'}</b><span>duration</span></div>
        <div><b>${s.distanceKm ? '~' + Math.round(s.distanceKm) + ' km' : '—'}</b><span>distance</span></div>
        <div><b>${s.rpe || '—'}</b><span>RPE target</span></div>
      </div>
      ${foot ? `<p class="details">${esc(s.details)}</p>` : guideHtml(s, w)}
      <h4>Log it</h4>
      <form id="logform" class="form" data-id="${esc(id)}" data-date="${date}">
        <div class="seg">
          <label><input type="radio" name="status" value="done" ${log.status !== 'skipped' ? 'checked' : ''}><span>Done</span></label>
          <label><input type="radio" name="status" value="skipped" ${log.status === 'skipped' ? 'checked' : ''}><span>Skipped</span></label>
        </div>
        <div class="grid2">
          <label>${foot ? 'Minutes played' : 'Duration (min)'}<input type="number" inputmode="numeric" name="durationMin" value="${log.durationMin != null ? log.durationMin : s.durationMin}"></label>
          ${Plan.isRun(s) ? `<label>Distance (km)<input type="number" inputmode="decimal" step="0.1" name="distanceKm" value="${log.distanceKm != null ? log.distanceKm : Math.round(s.distanceKm * 10) / 10}"></label>` : '<span></span>'}
        </div>
        <label>Effort felt (RPE 1–10): <output id="rpeOut">${rpe}</output><input type="range" min="1" max="10" name="rpe" value="${rpe}"></label>
        <label>Notes<textarea name="note" rows="2" placeholder="Feeling, pain, weather…">${esc(log.note || '')}</textarea></label>
        <div class="btns"><button type="submit" class="primary">Save</button>${log.status ? '<button type="button" data-action="unlog" data-id="' + esc(id) + '">Clear log</button>' : ''}</div>
      </form>
      ${foot ? '<p class="small muted">Football is fixed — edit matches in the Football tab.</p>'
        : s.fixed ? '<p class="small muted">The team run is fixed — change its day or duration in the Football tab, or log it as skipped.</p>' : `
        <h4>Change</h4>
        <div class="grid2"><select id="moveTo" aria-label="Move to">${moveOpts.join('')}</select>
        <button data-action="move" data-id="${esc(id)}" data-date="${date}">Move</button></div>
        <button class="danger mt" data-action="remove-session" data-id="${esc(id)}" data-date="${date}">Remove this session</button>`}`);
  }

  function dayMenu(date) {
    const d = dayFor(date);
    openSheet(`<h3>${fmtLong(date)}</h3>
      <div class="menu">
        <button data-action="day-add" data-kind="easy" data-date="${date}">+ Add an easy run (45')</button>
        <button data-action="day-add" data-kind="strength" data-date="${date}">+ Add a strength session</button>
        <button data-action="day-add" data-kind="cross" data-date="${date}">+ Add cross-training (bike / swim)</button>
        <button data-action="day-rest" data-date="${date}">Make it a rest day</button>
        ${d.overridden ? `<button data-action="day-reset" data-date="${date}">Reset to the generated plan</button>` : ''}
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
Rules: an override replaces ALL running/strength sessions of that date; [] means rest day. Never put football in "overrides". Keep the long-term progression unless I ask otherwise. The long run is ALWAYS on the weekend: Saturday by default (even when there is a match on Sunday — then keep it easy and at most ${fmtDur(p.maxWeekdayLongMin)}), Sunday only if Sunday has no match.`;
  }

  function extractJson(text) {
    const fences = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(m => m[1]).reverse();
    for (const f of fences) { try { const o = JSON.parse(f); if (o && typeof o === 'object') return o; } catch (e) { /* try next */ } }
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(text.slice(a, b + 1));
    throw new Error('No JSON block found in the answer.');
  }

  const ALLOWED = ['easy', 'recovery', 'long', 'b2b', 'quality', 'strength', 'shakeout', 'cross', 'race'];
  function validateCoach(obj) {
    const out = { overrides: {}, football: { addMatches: [], removeMatches: [], noTraining: [] }, note: '' };
    if (obj.overrides && typeof obj.overrides === 'object') {
      for (const [d, list] of Object.entries(obj.overrides)) {
        if (!D.valid(d)) throw new Error('Invalid date in overrides: ' + d);
        if (!Array.isArray(list)) throw new Error('Overrides for ' + d + ' must be a list.');
        out.overrides[d] = list.map(s => {
          if (!s || !ALLOWED.includes(s.type)) throw new Error(`Unknown session type on ${d}: ${s && s.type}`);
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
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'TrailPrep backup' }); return; }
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
      toast(`Moved to ${fmtDay(to)}${dayFor(to).football.length ? ' — careful, football that day' : ''}`);
    },
    'remove-session': el => {
      const d = el.dataset.date;
      setDay(d, dayFor(d).sessions.filter(x => x.id !== el.dataset.id));
      persist(); closeSheet(); render(true);
    },
    'day-add': el => {
      const d = el.dataset.date, p = state.profile, k = el.dataset.kind;
      const s = k === 'easy' ? { type: 'easy', title: "Easy 45'", durationMin: 45, distanceKm: Math.round(45 * 60 / p.easyPaceSec * 10) / 10, rpe: 3, details: 'Conversational pace (RPE 3).' }
        : k === 'strength' ? { type: 'strength', title: 'Strength', durationMin: 30, rpe: 5, details: 'Squats, split squats, single-leg deadlift, calf raises, core — 3 rounds.' }
        : { type: 'cross', title: "Cross-training 45'", durationMin: 45, rpe: 3, details: 'Bike, swim or elliptical, easy (RPE 3).' };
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
      if (!D.valid(date)) return toast('Pick a date');
      const f = state.football;
      f.matches = f.matches.filter(m => m.date !== date).concat([{ date, time, label }]).sort((a, b) => a.date.localeCompare(b.date));
      f.noMatch = f.noMatch.filter(x => x !== date);
      persist(); render(true); toast('Match added — plan updated');
    },
    'del-notrain': el => { state.football.noTraining = state.football.noTraining.filter(d => d !== el.dataset.date); persist(); render(true); },
    'add-notrain': () => {
      const d = $('#noTrainDate').value;
      if (!D.valid(d)) return toast('Pick a date');
      if (!state.football.noTraining.includes(d)) state.football.noTraining.push(d);
      persist(); render(true);
    },
    'fff-parse': () => {
      const res = FFF.parse($('#fffText').value, state.football.teamKey);
      ui.fff = res.length ? res : null;
      if (!res.length) toast('No match found in the pasted text');
      render(true);
    },
    'fff-replace': () => {
      const f = state.football;
      f.matches = ui.fff.map(m => ({ date: m.date, label: m.label, time: m.time }));
      f.matchMode = 'list'; ui.fff = null; persist(); render(true); toast('Match list replaced — plan updated');
    },
    'fff-merge': () => {
      const f = state.football;
      const map = new Map(f.matches.map(m => [m.date, m]));
      ui.fff.forEach(m => map.set(m.date, { date: m.date, label: m.label, time: m.time }));
      f.matches = [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
      ui.fff = null; persist(); render(true); toast('Matches added — plan updated');
    },

    'coach-chip': el => {
      const ta = $('#coachMsg');
      ta.value = (ta.value ? ta.value.trim() + '\n' : '') + el.textContent + ': ';
      ui.coachDraft = ta.value; ta.focus();
    },
    'coach-copy': async () => {
      ui.coachDraft = $('#coachMsg').value;
      const ok = await copyText(buildPrompt(ui.coachDraft));
      toast(ok ? 'Prompt copied — paste it in Claude' : 'Copy failed — try again');
    },
    'coach-preview': () => {
      ui.coachReply = $('#coachReply').value;
      try { ui.coachParsed = validateCoach(extractJson(ui.coachReply)); }
      catch (e) { ui.coachParsed = { error: 'Could not read the answer: ' + e.message }; }
      render(true);
    },
    'coach-apply': () => {
      if (!ui.coachParsed || ui.coachParsed.error) return;
      applyCoach(ui.coachParsed);
      ui.coachParsed = null; ui.coachReply = ''; ui.coachDraft = '';
      toast('Plan updated'); render(true);
    },
    'coach-undo': () => {
      const h = state.coachHistory.shift();
      if (!h) return;
      const snap = JSON.parse(h.snapshot);
      state.overrides = snap.overrides; state.football = snap.football;
      persist(); render(true); toast('Last change undone');
    },

    'add-race': () => {
      const p = state.profile;
      const date = $('#raceDate').value, name = $('#raceName').value.trim() || 'Trail';
      const km = parseFloat(String($('#raceKm').value).replace(',', '.')), elev = parseFloat($('#raceElev').value) || 0;
      if (!D.valid(date)) return toast('Pick a date');
      if (date >= p.raceDate) return toast('Must be before your main race');
      if (!(km > 0)) return toast('Enter the distance');
      if (D.diff(date, p.raceDate) < 21) toast('Less than 3 weeks before the main race — keep it easy');
      p.races = (p.races || []).filter(r => r.date !== date).concat([{ date, name, distanceKm: km, elevationM: elev }]);
      persist(); render(true); toast('Race added — plan adapted');
    },
    'del-race': el => {
      if (!confirm('Remove this race?')) return;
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
      if (!/^\d+$/.test(s.clientId || '') || !s.clientSecret) return toast('Enter your Client ID and Client Secret first');
      persist();
      location.href = Strava.authUrl(s.clientId);
    },
    'strava-code': () => {
      const c = $('#stravaCode').value;
      if (!c.trim()) return toast('Paste the code first');
      if (!state.strava.clientId || !state.strava.clientSecret) return toast('Enter your Client ID and Client Secret first');
      finishStravaConnect(c);
    },
    'copy-code': async () => { toast(await copyText(ui.stravaCode) ? 'Code copied' : 'Copy failed — select it by hand'); },
    'strava-sync': () => syncStrava(true),
    'cal-open': () => calendarOpen(),
    'cal-share': () => calendarShare(),
    'apply-fitness': () => {
      if (applyFitness(fitnessNow())) { persist(); render(true); toast('Level updated from Strava — plan recalculated'); }
    },
    'strava-disconnect': async () => {
      if (!confirm('Disconnect Strava? Imported activities and logs are kept.')) return;
      await Strava.deauthorize(state.strava);
      ['accessToken', 'refreshToken', 'expiresAt', 'athlete', 'lastError'].forEach(k => delete state.strava[k]);
      persist(); render(true); toast('Strava disconnected');
    },
    'export': () => exportData(),
    'clear-overrides': () => { if (confirm('Remove all manual and Claude edits from the plan?')) { state.overrides = {}; persist(); render(true); } },
    'reset': () => { if (confirm('Delete ALL data (settings, logs, edits)? Export a backup first if needed.')) { state = Plan.defaultState(); persist(); ui.week = null; render(); } },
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
          if (!s || s.version !== 1 || !s.profile) throw new Error('not a TrailPrep backup');
          if (!confirm('Replace all current data with this backup?')) return;
          const keep = state.strava || {};
          localStorage.setItem(KEY, txt); state = loadState();
          if (!state.strava.refreshToken && keep.refreshToken) {   // backups carry no Strava keys: keep the current connection
            ['clientId', 'clientSecret', 'accessToken', 'refreshToken', 'expiresAt', 'athlete'].forEach(k => { state.strava[k] = keep[k]; });
          }
          persist(); render(); toast('Backup imported');
        } catch (err) { toast('Import failed: ' + err.message); }
      });
      return;
    }
    const path = el.dataset && el.dataset.bind;
    if (!path) return;
    const kind = el.dataset.kind || 'text';
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (kind === 'num') { v = parseFloat(String(v).replace(',', '.')); if (!isFinite(v)) return toast('Enter a number'); }
    if (kind === 'date' && !D.valid(v)) return toast('Invalid date');
    if (kind === 'pace' || kind === 'hm') {
      const m = String(v).trim().match(/^(\d{1,2})[:h'.](\d{1,2})$/);
      if (!m) return toast(kind === 'pace' ? 'Use min:sec, e.g. 6:45' : 'Use h:mm, e.g. 10:00');
      v = kind === 'pace' ? (+m[1]) * 60 + (+m[2]) : (+m[1]) * 60 + (+m[2]);
    }
    if (path === 'profile.raceDate' && v <= state.profile.startDate) return toast('Race date must be after the plan start');
    if (path === 'profile.startDate' && v >= state.profile.raceDate) return toast('Plan start must be before the race');
    if (path === 'profile.easyPaceSec' && (v < 180 || v > 900)) return toast('Easy pace looks wrong');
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
    persist(); closeSheet(); render(true); toast('Saved');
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
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode unavailable */ });
  }

  const initTab = location.hash.slice(1);
  if (VIEWS[initTab]) ui.tab = initTab;
  render();
  handleStravaCallback().then(() => { render(true); maybeAutoSync(); });

  // test hook (used by test/tests.html only)
  window.__trailprep = { getState: () => state, syncStrava, dayFor };
})();
