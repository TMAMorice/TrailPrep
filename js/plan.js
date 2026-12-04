/* TrailPrep — plan engine.
 * Pure functions, no DOM. Builds a week-by-week ultra-trail plan around fixed
 * football sessions (training + matches), then applies per-date overrides
 * (manual moves or changes suggested by Claude).
 */
(function (global) {
  'use strict';

  // ---------- date helpers (local dates as 'YYYY-MM-DD', 0 = Monday) ----------
  const D = {
    parse(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); },
    fmt(dt) {
      return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
    },
    add(s, n) { const dt = D.parse(s); dt.setDate(dt.getDate() + n); return D.fmt(dt); },
    wd(s) { return (D.parse(s).getDay() + 6) % 7; },
    monday(s) { return D.add(s, -D.wd(s)); },
    diff(a, b) { return Math.round((D.parse(b) - D.parse(a)) / 86400000); },
    today() { return D.fmt(new Date()); },
    valid(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(D.parse(s)); },
  };

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const DAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  const TYPES = {
    easy:     { label: 'Easy run',      run: true },
    recovery: { label: 'Recovery run',  run: true },
    long:     { label: 'Long run',      run: true },
    b2b:      { label: 'Back-to-back',  run: true },
    quality:  { label: 'Quality',       run: true },
    shakeout: { label: 'Shake-out',     run: true },
    race:     { label: 'Race',          run: true },
    strength: { label: 'Strength',      run: false },
    cross:    { label: 'Cross-training', run: false },
    training: { label: 'Football training', football: true },
    match:    { label: 'Football match',    football: true },
  };
  const isRun = s => !!(TYPES[s.type] && TYPES[s.type].run);

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round5 = v => Math.max(5, Math.round(v / 5) * 5);
  const r1 = v => Math.round(v * 10) / 10;

  function fmtDur(min) {
    min = Math.round(min);
    if (min < 60) return min + "'";
    const h = Math.floor(min / 60), m = min % 60;
    return h + 'h' + (m ? String(m).padStart(2, '0') : '');
  }
  function fmtPace(sec) {
    sec = Math.round(sec);
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }

  // ---------- default state ----------
  function defaultState() {
    return {
      version: 1,
      profile: {
        raceName: 'Ultra-trail 70 km',
        raceDate: '2027-06-26',
        distanceKm: 70,
        elevationM: 500,
        goalMinutes: 600,
        startDate: '2026-12-07',
        currentWeeklyKm: 25,
        longestRecentKm: 12,
        easyPaceSec: 405,          // 6:45 /km
        longRunWeekday: 2,         // Wednesday, used when the weekend has a match
        maxWeekdayLongMin: 150,    // cap for a weekday long run
        runDaysMax: 5,
        strength: true,
        // preparation races: the plan lightens the days around them and uses them as the week's long run
        races: [
          { date: '2027-04-17', name: 'Trail 30 km', distanceKm: 30, elevationM: 700 },
        ],
      },
      football: {
        enabled: true,
        team: 'Espoir Saint-Jacut-les-Pins — D2 Groupe K',
        teamKey: 'ST JACUT',       // used to tell home/away when importing the FFF calendar
        seasonStart: '2026-08-01',
        seasonEnd: '2027-05-30',
        trainingWeekdays: [4],     // Friday
        trainingMin: 90,
        matchWeekday: 6,           // Sunday
        matchMin: 90,
        matchMode: 'list',         // 'weekly' = every match day in season; 'list' = only listed matches
        noMatch: [],
        noTraining: ['2026-12-25', '2027-01-01'],
        // [{date, label, time}] — all matches (list mode) or extra matches (weekly mode).
        // Source: FFF calendar of ST JACUT ESP seniors, 2026-2027 (cup rounds to be added as they come).
        matches: [
          { date: '2026-12-06', label: '@ Pluherlin La Gent', time: '15:00' },
          { date: '2026-12-13', label: 'vs Rieux St Melaine 2', time: '15:00' },
          { date: '2027-01-31', label: '@ St Perreux FC 2', time: '13:00' },
          { date: '2027-02-14', label: 'vs St Gorgon Etincelle', time: '15:00' },
          { date: '2027-02-21', label: '@ Béganne Gde Vilaine', time: '15:30' },
          { date: '2027-03-14', label: '@ Le Guerno SA', time: '15:30' },
          { date: '2027-03-21', label: 'vs Péaule Armoricaine 2', time: '15:30' },
          { date: '2027-04-04', label: '@ Peillac JA', time: '15:30' },
          { date: '2027-04-11', label: 'vs Caden St Sébastien', time: '15:30' },
          { date: '2027-04-18', label: '@ Basse Vilaine FC 2', time: '15:30' },
          { date: '2027-04-25', label: 'vs Pluherlin La Gent', time: '15:30' },
          { date: '2027-05-02', label: '@ Rieux St Melaine 2', time: '13:30' },
          { date: '2027-05-23', label: 'vs St Perreux FC 2', time: '15:30' },
          { date: '2027-05-30', label: '@ Allaire CSSG 2', time: '13:30' },
        ],
        labels: {},               // date -> label (opponent) for weekly matches
      },
      overrides: {},              // date -> [session] replaces generated running/strength sessions
      logs: {},                   // sessionId -> {status, durationMin, distanceKm, rpe, note}
      coachHistory: [],
      strava: {},                 // {clientId, clientSecret, accessToken, refreshToken, expiresAt, athlete, lastSync}
      activities: {},             // stravaId -> {date, sport, kind, name, distanceKm, movingMin, sessionId?}
    };
  }

  // ---------- football ----------
  function inSeason(f, date) { return date >= f.seasonStart && date <= f.seasonEnd; }

  function matchInfo(state, date) {
    const f = state.football;
    if (!f || !f.enabled) return null;
    const listed = (f.matches || []).find(m => m.date === date);
    if (listed) return { label: listed.label || '', time: listed.time || '' };
    if (f.matchMode === 'weekly' && inSeason(f, date) && D.wd(date) === f.matchWeekday &&
        !(f.noMatch || []).includes(date)) {
      return { label: (f.labels || {})[date] || '' };
    }
    return null;
  }

  function footballOn(state, date) {
    const f = state.football, ev = [];
    if (!f || !f.enabled) return ev;
    const m = matchInfo(state, date);
    if (m) {
      ev.push(mk(date, 'match', {
        title: 'Match' + (m.label ? ' ' + m.label : '') + (m.time ? ' · ' + m.time : ''), durationMin: f.matchMin, rpe: 8, fixed: true,
        details: 'Fixed. Counts as a hard interval session (≈ RPE 8). The day before is rest, the day after is recovery. Log the minutes you actually played.',
      }));
    } else if (inSeason(f, date) && (f.trainingWeekdays || []).includes(D.wd(date)) &&
               !(f.noTraining || []).includes(date)) {
      ev.push(mk(date, 'training', {
        title: 'Football training', durationMin: f.trainingMin, rpe: 6, fixed: true,
        details: 'Fixed. Counts as a moderate-to-hard session (≈ RPE 6). No running today.',
      }));
    }
    return ev;
  }

  // ---------- session factory & templates ----------
  function mk(date, type, o) {
    return Object.assign({ id: date + '-' + type, date, type, title: TYPES[type] ? TYPES[type].label : type,
      durationMin: 0, distanceKm: 0, rpe: 3, details: '' }, o);
  }
  const kmFor = (min, paceSec) => r1(min * 60 / paceSec);

  function racePaceSec(p) { return p.goalMinutes * 60 / p.distanceKm; }

  function longSession(date, min, w, p, capped) {
    const km = kmFor(min, p.easyPaceSec * 1.08);
    let det = 'Easy and conversational (RPE 3–4), on trail or rolling terrain. Walk the steep climbs — that is what you will do on race day.';
    if (min >= 75) det += ` Fuel from 45': ${w.phase === 'base' ? '30–60' : '60–90'} g carbs/hour + water/electrolytes.`;
    if (w.phase === 'build' && !w.recovery && w.phaseWeek % 2 === 1) det += " Finish with the last 20' at steady effort (RPE 5).";
    if (w.phase === 'specific') {
      det += ` Race rehearsal: same shoes, vest, food and drink as on race day. Run the flat sections of the last ${Math.min(60, round5(min * 0.25))}' at goal race effort (≈ ${fmtPace(racePaceSec(p) - 45)}–${fmtPace(racePaceSec(p) - 15)}/km).`;
    }
    if (capped) det += ' Shortened because of the match weekend — the big long runs are on your free weekends.';
    return mk(date, 'long', { title: 'Long run ' + fmtDur(min), durationMin: min, distanceKm: km, rpe: 4, details: det });
  }

  function b2bSession(date, min, p) {
    return mk(date, 'b2b', {
      title: 'Back-to-back ' + fmtDur(min), durationMin: min, distanceKm: kmFor(min, p.easyPaceSec * 1.08), rpe: 4,
      details: 'Day 2 of the back-to-back, on tired legs: easy (RPE 3–4), same kit and fuelling as race day. This teaches you to run the second half of the ultra.',
    });
  }

  function easySession(date, km, w, p) {
    const min = round5(km * p.easyPaceSec / 60);
    let det = `Conversational pace (RPE 3, around ${fmtPace(p.easyPaceSec)}/km or slower). You should be able to talk in full sentences.`;
    if ((w.phase === 'build' || w.phase === 'specific') && !w.recovery) det += " Finish with 4–6 × 20'' relaxed strides.";
    return mk(date, 'easy', { title: 'Easy ' + fmtDur(min), durationMin: min, distanceKm: kmFor(min, p.easyPaceSec), rpe: 3, details: det });
  }

  function recoverySession(date, p) {
    const min = 30;
    return mk(date, 'recovery', {
      title: 'Recovery 30\'', durationMin: min, distanceKm: kmFor(min, p.easyPaceSec * 1.12), rpe: 2,
      details: "Very easy jog on flat ground (RPE 2), or 30–40' of bike/swimming instead. Skip it if your legs are really sore after the match — rest is fine.",
    });
  }

  function qualitySession(date, w, n, p) {
    const pw = w.phaseWeek;
    let t, min, det, type = 'quality', rpe = 7;
    if (w.recovery) {
      type = 'easy'; rpe = 4; min = 40; t = 'Easy + strides';
      det = "40' easy (RPE 3) + 6 × 20'' strides (fast but relaxed), 1' walk/jog between. Recovery week: keep it fresh.";
    } else if (w.phase === 'base') {
      const reps = 6 + Math.min(4, Math.floor(pw / 2));
      min = 45; rpe = 5; t = 'Easy + hill sprints';
      det = `35' easy (RPE 3), then ${reps} × 12–15'' steep hill sprints at max power (RPE 9), walk down fully recovered (~90''). 10' easy cool-down. Builds power and tendon stiffness without much fatigue.`;
    } else if (w.phase === 'build') {
      const v = (pw + n) % 3, lvl = Math.min(2, Math.floor(pw / 3));
      if (v === 0) {
        const r = 3 + lvl, len = 8 + 2 * lvl;
        min = 25 + r * len + (r - 1) * 2; t = `Threshold ${r} × ${len}'`;
        det = `15' easy, then ${r} × ${len}' at threshold (RPE 7: comfortably hard, short sentences only), 2' easy jog between, 10' easy.`;
      } else if (v === 1) {
        const r = 6 + Math.min(4, pw);
        min = Math.round(25 + r * 3.5); rpe = 8; t = `Hill repeats ${r} × 90''`;
        det = `15' easy to a 6–10 % hill. ${r} × 90'' uphill at RPE 8 (short steps, strong arm drive), jog back down to recover. 10' easy. Alternate running and fast power-hiking on the last reps.`;
      } else {
        const r = 4 + lvl;
        min = 25 + r * 6; t = `Intervals ${r} × 4'`;
        det = `15' easy, then ${r} × 4' at RPE 8 with 2' easy jog, 10' easy. Ideally on a rolling trail.`;
      }
    } else if (w.phase === 'specific') {
      const blk = 20 + 5 * Math.min(3, pw);
      min = 30 + 2 * blk + 5; rpe = 6; t = `Race effort 2 × ${blk}'`;
      det = `20' easy, then 2 × ${blk}' at goal race effort (flat ≈ ${fmtPace(racePaceSec(p) - 45)}–${fmtPace(racePaceSec(p) - 15)}/km, power-hike any steep climb), 5' easy between, 10' easy. Practise eating and drinking on the move.`;
    } else { // taper
      if (w.w2r === 2) { min = 50; t = "Threshold 4 × 5'"; det = "15' easy, 4 × 5' at threshold (RPE 7), 2' easy jog, 10' easy. Sharp, not tiring."; }
      else { min = 40; t = "Sharpener 5 × 2'"; det = "15' easy, 5 × 2' at threshold (RPE 7), 2' easy jog, 10' easy. Keep the legs awake."; }
    }
    return mk(date, type, { title: t, durationMin: min, distanceKm: kmFor(min, p.easyPaceSec * 0.93), rpe, details: det });
  }

  function strengthSession(date, idx, w) {
    const a = idx % 2 === 0;
    const det = a
      ? '≈ 30\'. 3 rounds: 10 goblet squats · 8/leg Bulgarian split squats · 10/leg single-leg Romanian deadlift · 15 calf raises straight knee + 15 bent knee · 30\'\' side plank/side. Slow and controlled, leave 2 reps in reserve.'
      : '≈ 30\'. 3 rounds: 10/leg step-ups (knee height) · 8/leg lateral lunges · 20\'\' Copenhagen plank/side · 15 tibialis raises · 6 box jumps (skip the jumps in match weeks) · 45\'\' dead bug.';
    return mk(date, 'strength', { id: date + '-strength', title: a ? 'Strength A — legs' : 'Strength B — stability', durationMin: 30, rpe: 5, details: det });
  }

  // estimated time for a preparation race: 100 m D+ ≈ 1 km of extra effort, at a bit faster than easy pace
  function tuneUpMinutes(r, p) {
    return round5(((+r.distanceKm || 0) + (+r.elevationM || 0) / 100) * p.easyPaceSec * 0.95 / 60);
  }
  function tuneUpSession(r, p) {
    const min = tuneUpMinutes(r, p);
    return mk(r.date, 'race', {
      id: r.date + '-tuneup', tuneUp: true,
      title: (r.name || 'Race') + ' · ' + r.distanceKm + ' km' + (r.elevationM ? ' / ' + r.elevationM + ' m D+' : ''),
      durationMin: min, distanceKm: +r.distanceKm || 0, rpe: 7,
      details: `Preparation race, about ${fmtDur(min)}. Use it as a full rehearsal for 26 June: race shoes, vest, food every 30' (60–90 g carbs/h), drinking plan. ` +
        'Run it controlled: the first two thirds at RPE 5–6 (comfortably hard), walk the steep climbs, and push only in the last third if you feel good. ' +
        'This is a training stimulus, not your goal race; the next 2–3 days are easy.',
    });
  }

  function raceDetails(p) {
    return `Goal ${fmtDur(p.goalMinutes)} → average ${fmtPace(racePaceSec(p))}/km including aid stations. ` +
      'Start easy: first 2 hours at RPE 3–4, walk every steep climb from the first km. ' +
      "Fuel 60–90 g carbs/hour from the first 30', drink 500–750 ml/hour with sodium. " +
      'Biggest risk is going out too fast: if you feel great at km 40, hold the pace; push only after km 55.';
  }

  // ---------- plan generation ----------
  function generate(state) {
    const p = state.profile;
    const start = D.monday(p.startDate);
    const raceMon = D.monday(p.raceDate);
    const N = Math.max(1, Math.floor(D.diff(start, raceMon) / 7) + 1);
    const weeks = [];
    const phaseCount = {};

    for (let i = 0; i < N; i++) {
      const w2r = N - 1 - i;
      const phase = w2r === 0 ? 'race' : w2r <= 2 ? 'taper' : w2r <= 8 ? 'specific' : w2r <= 18 ? 'build' : 'base';
      phaseCount[phase] = phaseCount[phase] || 0;
      const phaseWeek = phaseCount[phase]++;
      const recovery = ['base', 'build', 'specific'].includes(phase) && i % 4 === 3 && w2r > 3;
      weeks.push({ index: i, monday: D.add(start, 7 * i), w2r, phase, phaseWeek, recovery });
    }

    // progression (geometric) over non-recovery base/build/specific weeks
    const prog = weeks.filter(w => ['base', 'build', 'specific'].includes(w.phase) && !w.recovery);
    const M = prog.length;
    const startKm = Math.max(15, +p.currentWeeklyKm || 0);
    let peakKm = Math.max(startKm, clamp(Math.round(startKm * 2.4), 50, 85));
    if (M > 1) peakKm = Math.min(peakKm, startKm * Math.pow(1.08, M - 1));
    const longPace = p.easyPaceSec * 1.08;
    const lrStart = clamp((+p.longestRecentKm || 8) * longPace / 60, 45, 150);
    let lrPeak = Math.max(lrStart, clamp(p.goalMinutes * 0.45, 150, 300));
    if (M > 1) lrPeak = Math.max(lrStart, Math.min(lrPeak, lrStart * Math.pow(1.1, M - 1)));

    let k = 0, lastKm = startKm, lastLr = lrStart;
    for (const w of weeks) {
      if (w.phase === 'race') { w.baseKm = 0; w.longMin = 0; }
      else if (w.phase === 'taper') {
        w.baseKm = peakKm * (w.w2r === 2 ? 0.7 : 0.5);
        w.longMin = lrPeak * (w.w2r === 2 ? 0.6 : 0.33);
      } else if (w.recovery) {
        w.baseKm = lastKm * 0.7; w.longMin = lastLr * 0.7;
      } else {
        const t = M > 1 ? k / (M - 1) : 1;
        w.baseKm = startKm * Math.pow(peakKm / startKm, t);
        w.longMin = lrStart * Math.pow(lrPeak / lrStart, t);
        lastKm = w.baseKm; lastLr = w.longMin; k++;
      }
      w.longMin = w.longMin ? round5(w.longMin) : 0;
      // back-to-back weekends in the specific phase; the last specific week keeps one big single long run
      w.b2bMin = (w.phase === 'specific' && !w.recovery && w.w2r >= 4) ? round5(Math.min(120, w.longMin * 0.45)) : 0;
      const prev = weeks[w.index - 1];
      if (prev && prev.tuneUp && w.longMin) {   // legs still recovering from last week's race
        w.longMin = round5(w.longMin * 0.75); w.b2bMin = 0;
      }
      buildWeek(state, w);
      finalize(state, w);
    }
    return { weeks, start, raceDate: p.raceDate, peakKm: Math.round(peakKm), lrPeak: round5(lrPeak) };
  }

  function tuneUps(state) {
    const p = state.profile;
    return (p.races || []).filter(r => r && D.valid(r.date) && r.date < p.raceDate);
  }

  function buildWeek(state, w) {
    const p = state.profile;
    const races = tuneUps(state);
    const raceGap = date => {   // days from `date` to the nearest preparation race (+ = race is later)
      let best = null;
      for (const r of races) { const g = D.diff(date, r.date); if (best === null || Math.abs(g) < Math.abs(best)) best = g; }
      return best;
    };
    const days = [];
    for (let i = 0; i < 7; i++) {
      const date = D.add(w.monday, i);
      const football = footballOn(state, date);
      const g = raceGap(date);
      days.push({
        date, wd: i, football, sessions: [],
        hasMatch: football.some(e => e.type === 'match'),
        hasTraining: football.some(e => e.type === 'training'),
        preMatch: !!matchInfo(state, D.add(date, 1)),
        postMatch: !!matchInfo(state, D.add(date, -1)),
        raceDay: g === 0, preRace: g === 1, postRace: g === -1,
        nearRace: g !== null && g !== 0 && Math.abs(g) <= 3,   // no intensity / long run 3 days either side
      });
    }
    w.days = days;
    w.warnings = [];
    const nMatch = days.filter(d => d.hasMatch).length;
    const nTrain = days.filter(d => d.hasTraining).length;
    w.footballFactor = Math.max(0.7, 1 - 0.07 * nTrain - 0.10 * nMatch);

    if (w.phase === 'race') { raceWeek(state, w); return; }
    w.targetKm = w.baseKm * w.footballFactor;

    // preparation race this week: it replaces the long run, and the week is lighter
    const raceDays = days.filter(d => d.raceDay);
    for (const d of raceDays) {
      const r = races.find(x => x.date === d.date);
      d.sessions.push(tuneUpSession(r, p));
      w.tuneUp = r;
      w.targetKm *= 0.8;
      if (d.football.length) w.warnings.push(`Football on the day of ${r.name}: choose one of the two.`);
      if (d.postMatch) w.warnings.push(`Match the day before ${r.name}: skip it or play very few minutes.`);
      if (matchInfo(state, D.add(d.date, 1))) w.warnings.push(`Match the day after ${r.name}: legs will be heavy and injury risk is higher — skip it or play limited minutes.`);
      if (w.phase === 'taper') w.warnings.push(`${r.name} falls in the taper: keep it very easy or reconsider it.`);
    }
    if (days.some(d => d.preRace || d.postRace) && !raceDays.length) {
      w.warnings.push('Preparation race around the start/end of this week: the days next to it are kept easy.');
    }

    const free = d => d.football.length === 0 && d.sessions.length === 0;
    const okHard = d => !!d && free(d) && !d.preMatch && !d.postMatch && !d.nearRace;
    const isHard = i => {
      const d = days[i];
      return !!d && (d.hasMatch || d.hasTraining || d.sessions.some(s => ['long', 'b2b', 'quality', 'race'].includes(s.type)));
    };

    // 1) long run — on a free weekend if possible, otherwise on a weekday (capped)
    const sat = days[5], sun = days[6];
    if (w.tuneUp) {
      // the race is this week's long run
    } else if (w.b2bMin && okHard(sat) && okHard(sun)) {
      sat.sessions.push(longSession(sat.date, round5(w.longMin * 0.8), w, p, false));
      sun.sessions.push(b2bSession(sun.date, w.b2bMin, p));
    } else {
      let longDay = null, min = w.longMin, capped = false;
      if (okHard(sun)) longDay = sun;
      else if (okHard(sat)) longDay = sat;
      else {
        const order = [p.longRunWeekday, 2, 3, 1, 0, 4].filter((v, i, a) => a.indexOf(v) === i && v < 5);
        longDay = order.map(i => days[i]).find(okHard) || null;
        if (longDay && min > p.maxWeekdayLongMin) { min = p.maxWeekdayLongMin; capped = true; }
      }
      if (!longDay) longDay = days.find(d => free(d) && !d.preMatch && !d.nearRace) || null;
      if (longDay && min) {
        longDay.sessions.push(longSession(longDay.date, min, w, p, capped));
        if (capped) w.warnings.push(`Match weekend: long run moved to ${DAYS_LONG[longDay.wd]} and capped at ${fmtDur(min)} (instead of ${fmtDur(w.longMin)}).`);
        if (w.b2bMin) w.warnings.push('Football this weekend: single long run instead of a back-to-back.');
      } else if (min) {
        w.warnings.push('No free day for the long run this week.');
      }
    }

    // 2) quality sessions (a match already counts as intensity)
    let nQ = 1;
    if (w.phase === 'build' && !w.recovery && nMatch === 0 && !w.tuneUp) nQ = 2;
    const qOrder = [1, 3, 2, 0, 5, 4, 6];
    for (let q = 0; q < nQ; q++) {
      let d = qOrder.map(i => days[i]).find(d => okHard(d) && !isHard(d.wd - 1) && !isHard(d.wd + 1));
      if (!d) d = qOrder.map(i => days[i]).find(okHard);
      if (!d) break;
      d.sessions.push(qualitySession(d.date, w, q, p));
    }

    // 3) easy runs to reach the target volume (keep ≥ 1 full rest day)
    const runKm = () => days.reduce((a, d) => a + d.sessions.filter(isRun).reduce((b, s) => b + s.distanceKm, 0), 0);
    const runDays = () => days.filter(d => d.sessions.some(isRun)).length;
    const restDays = () => days.filter(free).length;
    let remaining = w.targetKm - runKm();
    const recov = d => d.postMatch || d.postRace;
    const cands = [3, 2, 0, 4, 5, 1, 6].map(i => days[i]).filter(d => free(d) && !d.preMatch && !d.preRace)
      .sort((a, b) => (recov(a) ? 1 : 0) - (recov(b) ? 1 : 0));
    const slots = Math.min(cands.length, Math.max(0, p.runDaysMax - runDays()), Math.max(0, restDays() - 1));
    let nE = remaining >= 4 ? Math.min(slots, Math.ceil(remaining / 11)) : 0;
    // keep at least one easy run in normal training weeks (frequency matters, not only the long run)
    if (nE === 0 && slots > 0 && !w.recovery && ['base', 'build', 'specific'].includes(w.phase)) nE = 1;
    const chosen = cands.slice(0, nE);
    chosen.filter(recov).forEach(d => {
      const s = recoverySession(d.date, p); d.sessions.push(s); remaining -= s.distanceKm;
    });
    const normal = chosen.filter(d => !recov(d));
    if (normal.length) {
      const per = clamp(remaining / normal.length, 5, 16);
      normal.forEach(d => d.sessions.push(easySession(d.date, per, w, p)));
    }

    // 4) strength (on quality/easy days first; never the day before a match)
    if (p.strength) {
      const nS = w.phase === 'taper' ? (w.w2r === 2 ? 1 : 0) : (w.recovery || w.phase === 'specific') ? 1 : 2;
      const notOk = d => d.preMatch || d.hasMatch || d.hasTraining || d.raceDay || d.nearRace || d.sessions.some(s => ['long', 'b2b'].includes(s.type));
      const withQ = days.filter(d => d.sessions.some(s => s.type === 'quality'));
      const withE = days.filter(d => d.sessions.some(s => s.type === 'easy'));
      const freeD = days.filter(d => free(d) && !d.postMatch && !d.postRace);
      const order = [...new Set([...withQ, ...withE, ...freeD])].filter(d => !notOk(d));
      const placed = [];
      for (const d of order) {
        if (placed.length >= nS) break;
        if (placed.some(x => Math.abs(x.wd - d.wd) < 2)) continue;
        if (free(d) && restDays() <= 1) continue;
        d.sessions.push(strengthSession(d.date, placed.length, w));
        placed.push(d);
      }
    }

    if ((w.phase === 'taper') && nMatch) {
      w.warnings.push('Match during the taper: play limited minutes or skip it if you can.');
    }
  }

  function raceWeek(state, w) {
    const p = state.profile;
    const r = D.wd(p.raceDate);
    for (const d of w.days) {
      const dist = r - d.wd;
      if (dist === 0) {
        d.sessions.push(mk(d.date, 'race', { title: p.raceName, durationMin: p.goalMinutes, distanceKm: p.distanceKm, rpe: 7, details: raceDetails(p) }));
      } else if (dist === 2) {
        d.sessions.push(mk(d.date, 'shakeout', { title: "Shake-out 25'", durationMin: 25, distanceKm: kmFor(25, p.easyPaceSec), rpe: 3,
          details: "25' very easy + 4 × 20'' strides. Prepare your race kit and start eating a bit more carbohydrate." }));
      } else if (dist === 4) {
        d.sessions.push(mk(d.date, 'easy', { title: "Easy 40' + race effort", durationMin: 40, distanceKm: kmFor(40, p.easyPaceSec), rpe: 4,
          details: "40' easy including 3 × 3' at goal race effort. Feel the pace, nothing more." }));
      } else if (dist === 5 || dist === 6) {
        d.sessions.push(mk(d.date, 'easy', { title: "Easy 30'", durationMin: 30, distanceKm: kmFor(30, p.easyPaceSec), rpe: 3,
          details: "30' very easy. Sleep well this week." }));
      }
    }
    if (w.days.some(d => d.football.length && d.date <= p.raceDate)) {
      w.warnings.push('Football in race week: skip it (injury risk is not worth it).');
    }
  }

  function finalize(state, w) {
    for (const d of w.days) {
      const ov = state.overrides && state.overrides[d.date];
      if (Array.isArray(ov)) {
        d.sessions = ov.map((s, i) => Object.assign({ rpe: 3, durationMin: 0, distanceKm: 0, details: '', title: (TYPES[s.type] || {}).label || 'Session' },
          s, { id: d.date + '-o' + i, date: d.date }));
        d.overridden = true;
      }
    }
    const all = w.days.flatMap(d => d.sessions);
    w.plannedKm = r1(all.filter(isRun).reduce((a, s) => a + (+s.distanceKm || 0), 0));
    w.runLoad = Math.round(all.reduce((a, s) => a + (+s.durationMin || 0) * (+s.rpe || 0), 0));
    w.footLoad = Math.round(w.days.flatMap(d => d.football).reduce((a, s) => a + s.durationMin * s.rpe, 0));
    const longs = all.filter(s => s.type === 'long' || s.type === 'b2b' || s.type === 'race');
    w.longestMin = longs.length ? Math.max(...longs.map(s => s.durationMin)) : 0;
  }

  // ---------- queries ----------
  function weekIndexOf(plan, date) {
    const idx = Math.floor(D.diff(plan.start, date) / 7);
    return idx;
  }
  function dayOf(plan, date) {
    const i = weekIndexOf(plan, date);
    const w = plan.weeks[i];
    return w ? w.days.find(d => d.date === date) : null;
  }

  const PHASES = {
    base:     { label: 'Base',     desc: 'Aerobic foundation: easy volume, hill sprints, strength.' },
    build:    { label: 'Build',    desc: 'Threshold, hills and longer long runs.' },
    specific: { label: 'Specific', desc: 'Race effort, back-to-back long runs, nutrition rehearsal.' },
    taper:    { label: 'Taper',    desc: 'Volume down, a little intensity, arrive fresh.' },
    race:     { label: 'Race week', desc: 'Rest, sleep, carbs. You are ready.' },
  };

  global.Plan = { D, DAYS, DAYS_LONG, TYPES, PHASES, isRun, fmtDur, fmtPace, defaultState, matchInfo, footballOn, generate, weekIndexOf, dayOf, racePaceSec };
})(typeof window !== 'undefined' ? window : globalThis);
