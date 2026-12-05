/* TrailPrep — plan engine.
 * Pure functions, no DOM. Builds a week-by-week ultra-trail plan around fixed
 * football sessions (training + matches), then applies per-date overrides
 * (manual moves or changes suggested by Claude).
 */
(function (global) {
  'use strict';

  // translation (js/i18n.js); falls back to English with {placeholders} filled in
  const T = (s, v) => (global.I18N ? global.I18N.T(s, v)
    : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));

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
    teamrun:  { label: 'Team run',      run: true },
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
        historyFrom: '2026-07-01',  // Strava activities imported from this date to evaluate fitness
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
        // team run: the squad runs together (not a football session). Fixed, counts as a run.
        teamRun: true,
        teamRunWeekday: 2,         // Wednesday
        teamRunMin: 60,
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
      // iPhone Calendar export: event times and reminders
      calendar: { weekdayTime: '18:30', weekendTime: '09:30', alarmMin: 60, evening: true, strength: false, football: false, weeks: 0, lastExport: null },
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
        title: T('Match') + (m.label ? ' ' + m.label : '') + (m.time ? ' · ' + m.time : ''), durationMin: f.matchMin, rpe: 8, fixed: true,
        details: T('Fixed. Counts as a hard interval session (≈ RPE 8). The day before is rest, the day after is recovery. Log the minutes you actually played.'),
      }));
    } else if (inSeason(f, date) && (f.trainingWeekdays || []).includes(D.wd(date)) &&
               !(f.noTraining || []).includes(date)) {
      ev.push(mk(date, 'training', {
        title: T('Football training'), durationMin: f.trainingMin, rpe: 6, fixed: true,
        details: T('Fixed. Counts as a moderate-to-hard session (≈ RPE 6). No running today.'),
      }));
    }
    return ev;
  }

  // team run with the squad: fixed on its weekday during the season, unless there is a match that day or it is cancelled
  function teamRunOn(state, date) {
    const f = state.football;
    if (!f || !f.enabled || !f.teamRun || !inSeason(f, date)) return false;
    if (D.wd(date) !== (f.teamRunWeekday == null ? 2 : f.teamRunWeekday)) return false;
    return !matchInfo(state, date) && !(f.noTraining || []).includes(date);
  }

  // ---------- session factory & templates ----------
  function mk(date, type, o) {
    return Object.assign({ id: date + '-' + type, date, type, title: TYPES[type] ? TYPES[type].label : type,
      durationMin: 0, distanceKm: 0, rpe: 3, details: '' }, o);
  }
  const kmFor = (min, paceSec) => r1(min * 60 / paceSec);

  function racePaceSec(p) { return p.goalMinutes * 60 / p.distanceKm; }

  // ---------- effort zones (shown in the session guide) ----------
  function zones(p) {
    const e = p.easyPaceSec, rp = racePaceSec(p);
    const z = (name, rpe, pace, feel) => ({ name: T(name), rpe, pace, feel: T(feel) });
    return {
      recovery:  z('Recovery', '2', [e + 30, e + 75], 'Very easy jog. You could chat the whole time.'),
      easy:      z('Easy', '3', [e, e + 40], 'Conversational: full sentences, breathing through the nose is possible. If in doubt, slower.'),
      steady:    z('Steady', '5', [e - 35, e - 15], 'Focused but relaxed. Short sentences only.'),
      race:      z('Goal race effort', '5–6', [rp - 45, rp - 15], 'The effort you could hold for the whole ultra on the flat. Power-hike the steep climbs.'),
      threshold: z('Threshold', '7', [Math.round(e * 0.84), Math.round(e * 0.88)], 'Comfortably hard: a few words at a time. You could hold it for about 45–60 min.'),
      hard:      z('Hard', '8', [Math.round(e * 0.78), Math.round(e * 0.82)], 'Hard: single words only. On a hill, go by effort, not by pace.'),
      hill:      z('Hard uphill', '8', null, 'Strong but controlled. Short steps, drive the arms, stay tall. Ignore the pace.'),
      max:       z('Sprint uphill', '9', null, 'Near all-out, powerful and tall. Stop before your form breaks.'),
      strides:   z('Strides', '—', null, 'Accelerate smoothly to fast-but-relaxed over 20″, then walk/jog back. Not a sprint.'),
      jog:       z('Recovery jog / walk', '2', null, 'Very easy jog or walk, until your breathing is back to normal.'),
      strength:  z('Strength', '5', null, 'Slow and controlled. Stop with 2 reps left in the tank.'),
    };
  }
  // a step of the session guide; label, duration and note are translated here
  const st = (label, dur, effort, note, extra) => Object.assign({ label: T(label), dur: T(dur), effort, note: note ? T(note) : '' },
    extra && extra.rec ? { rec: T(extra.rec) } : {});

  const WHY = {
    easy: 'Builds your aerobic engine and running economy with little fatigue. Most of your running should feel like this.',
    recovery: 'Promotes blood flow to speed up recovery. It should feel almost too easy.',
    teamrun: 'Counts as one of your weekly runs. Its kilometres are part of your volume, so the plan adds fewer easy runs.',
    long: 'The key session for an ultra: trains endurance, fat burning, legs, gut (fuelling) and kit on long efforts.',
    b2b: 'Running on tired legs the day after the long run simulates the second half of the ultra without one huge, risky run.',
    quality: 'Raises your threshold and power, so your easy pace gets faster and climbs feel easier.',
    strength: 'Stronger legs and hips = fewer injuries and better downhill running. Calf and tibialis work protects against Achilles and shin problems.',
    shakeout: 'Keeps the legs loose before the race without adding fatigue.',
    race: 'Execute the plan: patience early, eat and drink on schedule.',
  };

  function longSession(date, min, w, p, capped) {
    const km = kmFor(min, p.easyPaceSec * 1.08);
    const fuel = min >= 90 ? T("Eat from 45': {g} g carbs/hour (gel, bar, drink) and drink regularly.", { g: w.phase === 'base' ? '40–60' : w.phase === 'build' ? '60–75' : '70–90' })
      : min >= 60 ? T("Take water and sip regularly; a gel or banana after 45' if you feel like it.") : T('Take water if it is warm.');
    let finMin = 0, fin = null;
    if (w.phase === 'build' && !w.recovery && !capped && w.phaseWeek % 2 === 1) { finMin = 20; fin = st('Finish', "20'", 'steady', 'Pick up to steady effort for the last 20 minutes, then walk 2–3 minutes.'); }
    if (w.phase === 'specific' && !capped) {
      finMin = Math.min(60, round5(min * 0.25));
      fin = st('Race-effort block', fmtDur(finMin), 'race', 'Run the flat and runnable sections at goal race effort; power-hike the climbs. Same food and drink as on race day.');
    }
    const steps = [
      st('Start', "15'", 'easy', 'Start slower than you think. Let your body warm up.'),
      Object.assign(st('Main part', fmtDur(Math.max(10, min - 15 - finMin)), 'easy'), { note: T('Trail or rolling terrain. Power-hike every steep climb, run the rest gently.') + ' ' + fuel }),
    ];
    if (fin) steps.push(fin);
    let det = T('Easy and conversational (RPE 3–4), on trail or rolling terrain. Walk the steep climbs — that is what you will do on race day.');
    if (min >= 75) det += ' ' + T("Fuel from 45': {g} g carbs/hour + water/electrolytes.", { g: w.phase === 'base' ? '30–60' : '60–90' });
    if (w.phase === 'build' && !w.recovery && !capped && w.phaseWeek % 2 === 1) det += ' ' + T("Finish with the last 20' at steady effort (RPE 5).");
    if (w.phase === 'specific' && !capped) {
      det += ' ' + T("Race rehearsal: same shoes, vest, food and drink as on race day. Run the flat sections of the last {m}' at goal race effort (≈ {a}–{b}/km).",
        { m: Math.min(60, round5(min * 0.25)), a: fmtPace(racePaceSec(p) - 45), b: fmtPace(racePaceSec(p) - 15) });
    }
    if (capped) det += ' ' + T('Capped because of the football match next to it: stay at RPE 3, no fast finish — the big long runs are on your free weekends.');
    return mk(date, 'long', { title: T('Long run {d}', { d: fmtDur(min) }), durationMin: min, distanceKm: km, rpe: 4, details: det, steps,
      bring: min >= 75 ? T('Running vest or belt, 1–1.5 L of water, food for {h} h, phone, windproof jacket if cold.', { h: Math.ceil(min / 60) }) : '' });
  }

  function b2bSession(date, min, p) {
    return mk(date, 'b2b', {
      title: T('Back-to-back {d}', { d: fmtDur(min) }), durationMin: min, distanceKm: kmFor(min, p.easyPaceSec * 1.08), rpe: 4,
      steps: [st('Whole run', fmtDur(min), 'easy', 'Legs will feel tired from yesterday: that is the point. Keep it easy, walk the climbs, same kit and food as race day.')],
      bring: T('Same vest, food and drink as on race day.'),
      details: T('Day 2 of the back-to-back, on tired legs: easy (RPE 3–4), same kit and fuelling as race day. This teaches you to run the second half of the ultra.'),
    });
  }

  function easySession(date, km, w, p) {
    const min = round5(km * p.easyPaceSec / 60);
    let det = T('Conversational pace (RPE 3, around {p}/km or slower). You should be able to talk in full sentences.', { p: fmtPace(p.easyPaceSec) });
    const steps = [st('Whole run', fmtDur(min), 'easy', 'Flat or rolling. Keep the effort easy even on small hills.')];
    if ((w.phase === 'build' || w.phase === 'specific') && !w.recovery) {
      det += ' ' + T("Finish with 4–6 × 20'' relaxed strides.");
      steps.push(st('Strides', "4–6 × 20''", 'strides', 'At the end, on flat ground. Walk back between each one.'));
    }
    return mk(date, 'easy', { title: T('Easy {d}', { d: fmtDur(min) }), durationMin: min, distanceKm: kmFor(min, p.easyPaceSec), rpe: 3, details: det, steps });
  }

  function teamRunSession(date, state) {
    const p = state.profile, min = +state.football.teamRunMin || 60;
    return mk(date, 'teamrun', {
      id: date + '-teamrun', fixed: true,
      title: T('Team run {d}', { d: fmtDur(min) }), durationMin: min, distanceKm: kmFor(min, p.easyPaceSec), rpe: 4,
      details: T('Fixed: run with the team. Stay conversational if you can. If the group pushes the pace, it becomes a harder session: then keep the next day really easy.'),
      steps: [
        st('With the group', fmtDur(min), 'easy', 'Aim for easy to steady effort. Running together is great for consistency — do not race your teammates.'),
        st('If the pace is high', '', 'steady', 'Fine once in a while, but stay below threshold (you should still manage short sentences). Tell the coach in your notes.'),
      ],
      where: T('With the team, from the club.'),
    });
  }

  function recoverySession(date, p) {
    const min = 30;
    return mk(date, 'recovery', {
      title: T("Recovery 30'"), durationMin: min, distanceKm: kmFor(min, p.easyPaceSec * 1.12), rpe: 2,
      steps: [st('Whole run', "30'", 'recovery', "Flat ground. Or replace it with 30–40' of bike or swimming. Sore legs? Rest instead.")],
      details: T("Very easy jog on flat ground (RPE 2), or 30–40' of bike/swimming instead. Skip it if your legs are really sore after the match — rest is fine."),
    });
  }

  function qualitySession(date, w, n, p) {
    const pw = w.phaseWeek;
    let t, min, det, type = 'quality', rpe = 7, steps, where = '';
    const wu = m => st('Warm-up', m + "'", 'easy', 'Easy jog, the last minutes a little faster.');
    const cd = st('Cool-down', "10'", 'easy', 'Very easy jog, then a few minutes of walking.');
    if (w.recovery) {
      type = 'easy'; rpe = 4; min = 40; t = T('Easy + strides');
      det = T("40' easy (RPE 3) + 6 × 20'' strides (fast but relaxed), 1' walk/jog between. Recovery week: keep it fresh.");
      steps = [st('Easy run', "40'", 'easy', 'Recovery week: stay fresh.'), st('Strides', "6 × 20''", 'strides', "1' walk/jog between each one.")];
    } else if (w.phase === 'base') {
      const reps = 6 + Math.min(4, Math.floor(pw / 2));
      min = 45; rpe = 5; t = T('Easy + hill sprints');
      det = T("35' easy (RPE 3), then {r} × 12–15'' steep hill sprints at max power (RPE 9), walk down fully recovered (~90''). 10' easy cool-down. Builds power and tendon stiffness without much fatigue.", { r: reps });
      where = T('A short, steep hill (8–15 %) near the end of your easy loop.');
      steps = [st('Easy run', "35'", 'easy', 'Finish it at the bottom of the hill.'),
        Object.assign(st('Hill sprints', '', 'max', '', { rec: "Walk back down slowly, ~90'' — fully recovered before the next one." }), { dur: `${reps} × 12–15''` }), cd];
    } else if (w.phase === 'build') {
      const v = (pw + n) % 3, lvl = Math.min(2, Math.floor(pw / 3));
      if (v === 0) {
        const r = 3 + lvl, len = 8 + 2 * lvl;
        min = 25 + r * len + (r - 1) * 2; t = T("Threshold {r} × {len}'", { r, len });
        det = T("15' easy, then {r} × {len}' at threshold (RPE 7: comfortably hard, short sentences only), 2' easy jog between, 10' easy.", { r, len });
        where = T('Flat road, path or gentle trail where you can keep a steady rhythm.');
        steps = [wu(15), Object.assign(st('Threshold', '', 'threshold', 'Even effort from the first to the last rep: the last one should be the fastest, not the first.', { rec: "2' easy jog between reps." }), { dur: `${r} × ${len}'` }), cd];
      } else if (v === 1) {
        const r = 6 + Math.min(4, pw);
        min = Math.round(25 + r * 3.5); rpe = 8; t = T("Hill repeats {r} × 90''", { r });
        det = T("15' easy to a 6–10 % hill. {r} × 90'' uphill at RPE 8 (short steps, strong arm drive), jog back down to recover. 10' easy. Alternate running and fast power-hiking on the last reps.", { r });
        where = T('A 6–10 % hill that takes at least 90 seconds to climb.');
        steps = [wu(15), Object.assign(st('Hill repeats', '', 'hill', 'On the last 2–3 reps, alternate running and fast power-hiking (hands on thighs) — that is what you will do in the race.', { rec: 'Jog slowly back down.' }), { dur: `${r} × 90''` }), cd];
      } else {
        const r = 4 + lvl;
        min = 25 + r * 6; t = T("Intervals {r} × 4'", { r });
        det = T("15' easy, then {r} × 4' at RPE 8 with 2' easy jog, 10' easy. Ideally on a rolling trail.", { r });
        where = T('Ideally a rolling trail; a flat road works too.');
        steps = [wu(15), Object.assign(st('Intervals', '', 'hard', 'Hard but repeatable: you must be able to do all the reps at the same effort.', { rec: "2' easy jog between reps." }), { dur: `${r} × 4'` }), cd];
      }
    } else if (w.phase === 'specific') {
      const blk = 20 + 5 * Math.min(3, pw);
      min = 30 + 2 * blk + 5; rpe = 6; t = T("Race effort 2 × {b}'", { b: blk });
      det = T("20' easy, then 2 × {b}' at goal race effort (flat ≈ {p1}–{p2}/km, power-hike any steep climb), 5' easy between, 10' easy. Practise eating and drinking on the move.",
        { b: blk, p1: fmtPace(racePaceSec(p) - 45), p2: fmtPace(racePaceSec(p) - 15) });
      where = T('Trail with some climbs, similar to the race.');
      steps = [wu(20), Object.assign(st('Race effort', '', 'race', 'Take a gel or a few sips during each block: practise eating on the move.', { rec: "5' easy between the blocks." }), { dur: `2 × ${blk}'` }), cd];
    } else { // taper
      if (w.w2r === 2) { min = 50; t = T("Threshold 4 × 5'"); det = T("15' easy, 4 × 5' at threshold (RPE 7), 2' easy jog, 10' easy. Sharp, not tiring."); }
      else { min = 40; t = T("Sharpener 5 × 2'"); det = T("15' easy, 5 × 2' at threshold (RPE 7), 2' easy jog, 10' easy. Keep the legs awake."); }
      steps = [wu(15), st('Threshold', w.w2r === 2 ? "4 × 5'" : "5 × 2'", 'threshold', 'Sharp, not tiring. Finish feeling you could do more.', { rec: "2' easy jog between reps." }), cd];
    }
    return mk(date, type, { title: t, durationMin: min, distanceKm: kmFor(min, p.easyPaceSec * 0.93), rpe, details: det, steps, where });
  }

  function strengthSession(date, idx, w) {
    const a = idx % 2 === 0;
    const det = a
      ? T("≈ 30'. 3 rounds: 10 goblet squats · 8/leg Bulgarian split squats · 10/leg single-leg Romanian deadlift · 15 calf raises straight knee + 15 bent knee · 30'' side plank/side. Slow and controlled, leave 2 reps in reserve.")
      : T("≈ 30'. 3 rounds: 10/leg step-ups (knee height) · 8/leg lateral lunges · 20'' Copenhagen plank/side · 15 tibialis raises · 6 box jumps (skip the jumps in match weeks) · 45'' dead bug.");
    const ex = a
      ? [['Goblet squat', '10', 'Hold a weight at your chest, sit down between your heels, knees follow the toes.'],
         ['Bulgarian split squat', '8 / leg', 'Back foot on a bench or chair, go down slowly (3 s).'],
         ['Single-leg Romanian deadlift', '10 / leg', 'Hips back, back flat, feel the hamstring stretch.'],
         ['Calf raises', '15 straight knee + 15 bent knee', 'On a step, full range, slow on the way down.'],
         ['Side plank', "30'' / side", 'Body in a straight line, hips high.']]
      : [['Step-ups', '10 / leg', 'Knee-height box or bench; push through the heel of the top leg.'],
         ['Lateral lunges', '8 / leg', 'Sit back into the hip, the other leg straight.'],
         ['Copenhagen plank', "20'' / side", 'Top leg on a bench, lift the hips (knee on the bench to make it easier).'],
         ['Tibialis raises', '15', 'Back against a wall, heels on the floor, lift the toes.'],
         ['Box jumps', '6', 'Land softly. Skip them in match weeks.'],
         ['Dead bug', "45''", 'Lower back pressed into the floor the whole time.']];
    const steps = [st('Warm-up', "5'", 'easy', 'Jumping jacks, leg swings, a few squats without weight.'),
      ...ex.map(([n, r, note]) => st(n, r, 'strength', note)),
      st('Rounds', '3 ×', 'strength', 'Do the whole list 3 times, 1–2 minutes rest between rounds.')];
    return mk(date, 'strength', { id: date + '-strength', title: a ? T('Strength A — legs') : T('Strength B — stability'), durationMin: 30, rpe: 5, details: det, steps,
      where: T('At home: a chair or bench, a step, and a weight (dumbbell, kettlebell or a filled backpack).') });
  }

  // estimated time for a preparation race: 100 m D+ ≈ 1 km of extra effort, at a bit faster than easy pace
  function tuneUpMinutes(r, p) {
    return round5(((+r.distanceKm || 0) + (+r.elevationM || 0) / 100) * p.easyPaceSec * 0.95 / 60);
  }
  function tuneUpSession(r, p) {
    const min = tuneUpMinutes(r, p);
    return mk(r.date, 'race', {
      id: r.date + '-tuneup', tuneUp: true,
      title: (r.name || T('Race')) + ' · ' + r.distanceKm + ' km' + (r.elevationM ? ' / ' + r.elevationM + ' m D+' : ''),
      durationMin: min, distanceKm: +r.distanceKm || 0, rpe: 7,
      steps: [
        st('Before', 'evening + morning', 'easy', "Carb-rich dinner, breakfast 3 h before the start. 10' easy jog + a few strides as warm-up."),
        st('First two thirds', fmtDur(round5(min * 0.66)), 'steady', "Controlled, never in the red. Walk every steep climb from the start. Eat every 30' (60–90 g carbs/h), drink to thirst."),
        st('Last third', fmtDur(round5(min * 0.34)), 'steady', 'If you feel good, push gradually (RPE 7). If not, stay steady — it is training, not your goal race.'),
        st('After', 'next 2–3 days', 'recovery', "Eat and drink within 30'. The next days are easy or rest."),
      ],
      bring: T('Race kit you will use in June: shoes, vest, poles if you plan to use them, the food and drink you will use on race day.'),
      details: T("Preparation race, about {d}. Use it as a full rehearsal for your goal race: race shoes, vest, food every 30' (60–90 g carbs/h), drinking plan.", { d: fmtDur(min) }) + ' ' +
        T('Run it controlled: the first two thirds at RPE 5–6 (comfortably hard), walk the steep climbs, and push only in the last third if you feel good.') + ' ' +
        T('This is a training stimulus, not your goal race; the next 2–3 days are easy.'),
    });
  }

  function raceDetails(p) {
    return T('Goal {g} → average {p}/km including aid stations.', { g: fmtDur(p.goalMinutes), p: fmtPace(racePaceSec(p)) }) + ' ' +
      T('Start easy: first 2 hours at RPE 3–4, walk every steep climb from the first km.') + ' ' +
      T("Fuel 60–90 g carbs/hour from the first 30', drink 500–750 ml/hour with sodium.") + ' ' +
      T('Biggest risk is going out too fast: if you feel great at km 40, hold the pace; push only after km 55.');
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
      if (d.football.length) w.warnings.push(T('Football on the day of {n}: choose one of the two.', { n: r.name }));
      if (d.postMatch) w.warnings.push(T('Match the day before {n}: skip it or play very few minutes.', { n: r.name }));
      if (matchInfo(state, D.add(d.date, 1))) w.warnings.push(T('Match the day after {n}: legs will be heavy and injury risk is higher — skip it or play limited minutes.', { n: r.name }));
      if (w.phase === 'taper') w.warnings.push(T('{n} falls in the taper: keep it very easy or reconsider it.', { n: r.name }));
    }
    // fixed team run (e.g. every Wednesday of the season); not on a race day or the day before
    for (const d of days) {
      if (teamRunOn(state, d.date) && !d.raceDay && !d.preRace && !d.hasTraining) d.sessions.push(teamRunSession(d.date, state));
    }
    if (days.some(d => d.preRace || d.postRace) && !raceDays.length) {
      w.warnings.push(T('Preparation race around the start/end of this week: the days next to it are kept easy.'));
    }

    const free = d => d.football.length === 0 && d.sessions.length === 0;
    const okHard = d => !!d && free(d) && !d.preMatch && !d.postMatch && !d.nearRace;
    const isHard = i => {
      const d = days[i];
      return !!d && (d.hasMatch || d.hasTraining || d.sessions.some(s => ['long', 'b2b', 'quality', 'race'].includes(s.type)));
    };

    // 1) long run — RULE: always on the weekend. Saturday by default; Sunday only if Sunday has no match
    //    (and Saturday is taken). The day before / after a match it is capped (profile.maxWeekdayLongMin).
    //    A weekday is used only if neither weekend day is possible (e.g. matches on both days).
    const sat = days[5], sun = days[6];
    const okLong = d => free(d) && !d.raceDay && !d.preRace && !d.postRace;
    if (w.tuneUp) {
      // the race is this week's long run
    } else if (w.b2bMin && okHard(sat) && okHard(sun)) {
      sat.sessions.push(longSession(sat.date, round5(w.longMin * 0.8), w, p, false));
      sun.sessions.push(b2bSession(sun.date, w.b2bMin, p));
    } else {
      let longDay = null, min = w.longMin, capped = false;
      if (okLong(sat)) longDay = sat;
      else if (okLong(sun)) longDay = sun;
      if (longDay) {
        if ((longDay.preMatch || longDay.postMatch) && min > p.maxWeekdayLongMin) {
          min = p.maxWeekdayLongMin; capped = true;
          const v = { day: DAYS_LONG[longDay.wd], m: fmtDur(min), n: fmtDur(w.longMin) };
          w.warnings.push(longDay.preMatch
            ? T("Match on {next}: {day}'s long run is capped at {m} (instead of {n}). Keep it truly easy.", Object.assign({ next: DAYS_LONG[(longDay.wd + 1) % 7] }, v))
            : T("Match the day before: {day}'s long run is capped at {m} (instead of {n}). Keep it truly easy.", v));
        }
        if (longDay.nearRace) {
          min = round5(Math.min(min, w.longMin * 0.6));
          w.warnings.push(T("Preparation race within 3 days: {day}'s long run is shortened to {m}.", { day: DAYS_LONG[longDay.wd], m: fmtDur(min) }));
        }
      } else {
        const order = [p.longRunWeekday, 2, 3, 1, 0, 4].filter((v, i, a) => a.indexOf(v) === i && v < 5);
        longDay = order.map(i => days[i]).find(okHard) || days.find(d => free(d) && !d.preMatch && !d.nearRace) || null;
        if (longDay && min > p.maxWeekdayLongMin) { min = p.maxWeekdayLongMin; capped = true; }
        if (longDay) w.warnings.push(capped ? T('No free weekend day: long run moved to {day} and capped at {m}.', { day: DAYS_LONG[longDay.wd], m: fmtDur(min) })
          : T('No free weekend day: long run moved to {day}.', { day: DAYS_LONG[longDay.wd] }));
      }
      if (longDay && min) {
        longDay.sessions.push(longSession(longDay.date, min, w, p, capped));
        if (w.b2bMin) w.warnings.push(T('Football this weekend: single long run instead of a back-to-back.'));
      } else if (min) {
        w.warnings.push(T('No free day for the long run this week.'));
      }
    }

    // 2) quality sessions (a match already counts as intensity)
    // the team run already adds a group session: then max 1 quality, and none in recovery weeks
    const teamRun = days.some(d => d.sessions.some(s => s.type === 'teamrun'));
    let nQ = teamRun && w.recovery ? 0 : 1;
    if (w.phase === 'build' && !w.recovery && nMatch === 0 && !w.tuneUp && !teamRun) nQ = 2;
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
    if (nE === 0 && slots > 0 && !w.recovery && !teamRun && ['base', 'build', 'specific'].includes(w.phase)) nE = 1;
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
      w.warnings.push(T('Match during the taper: play limited minutes or skip it if you can.'));
    }
  }

  function raceWeek(state, w) {
    const p = state.profile;
    const r = D.wd(p.raceDate);
    for (const d of w.days) {
      const dist = r - d.wd;
      if (dist === 0) {
        d.sessions.push(mk(d.date, 'race', { title: p.raceName, durationMin: p.goalMinutes, distanceKm: p.distanceKm, rpe: 7, details: raceDetails(p),
          steps: [
            st('First 2 hours', "2h", 'easy', "Hold back. Walk every steep climb from the first km. Eat from 30'."),
            st('Middle', 'until km 55', 'race', 'Steady goal effort. 60–90 g carbs/hour, 500–750 ml/hour with salt. Do not chase anyone.'),
            st('Last 15 km', 'to the finish', 'steady', 'If you still feel good, push gradually. Keep eating until the end.'),
          ],
          bring: T('Mandatory race kit, food for the whole race (60–90 g carbs/h), drinks with salt, poles if you trained with them.') }));
      } else if (dist === 2) {
        d.sessions.push(mk(d.date, 'shakeout', { title: T("Shake-out 25'"), durationMin: 25, distanceKm: kmFor(25, p.easyPaceSec), rpe: 3,
          details: T("25' very easy + 4 × 20'' strides. Prepare your race kit and start eating a bit more carbohydrate."),
          steps: [st('Easy jog', "25'", 'easy', 'Very easy.'), st('Strides', "4 × 20''", 'strides', 'Then prepare your race kit.')] }));
      } else if (dist === 4) {
        d.sessions.push(mk(d.date, 'easy', { title: T("Easy 40' + race effort"), durationMin: 40, distanceKm: kmFor(40, p.easyPaceSec), rpe: 4,
          details: T("40' easy including 3 × 3' at goal race effort. Feel the pace, nothing more."),
          steps: [st('Easy', "20'", 'easy'), st('Race effort', "3 × 3'", 'race', 'Feel the pace, nothing more.', { rec: "2' easy between." }), st('Easy', "10'", 'easy')] }));
      } else if (dist === 5 || dist === 6) {
        d.sessions.push(mk(d.date, 'easy', { title: T('Easy {d}', { d: "30'" }), durationMin: 30, distanceKm: kmFor(30, p.easyPaceSec), rpe: 3,
          details: T("30' very easy. Sleep well this week."), steps: [st('Easy jog', "30'", 'easy', 'Very easy. Sleep well this week.')] }));
      }
    }
    if (w.days.some(d => d.football.length && d.date <= p.raceDate)) {
      w.warnings.push(T('Football in race week: skip it (injury risk is not worth it).'));
    }
  }

  function finalize(state, w) {
    for (const d of w.days) {
      const ov = state.overrides && state.overrides[d.date];
      if (Array.isArray(ov)) {
        const fixed = d.sessions.filter(s => s.fixed);   // the team run is fixed like football: edits never remove it
        d.sessions = fixed.concat(ov.filter(s => s && s.type !== 'teamrun').map((s, i) => Object.assign({ rpe: 3, durationMin: 0, distanceKm: 0, details: '', title: (TYPES[s.type] || {}).label || T('Session') },
          s, { id: d.date + '-o' + i, date: d.date })));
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

  // ---------- session guide (what to do, how it should feel, fuelling) ----------
  /* Fuelling plan for a session of `min` minutes. Standard endurance guidance:
   * carbs 30–60 g/h (base) up to 60–90 g/h (specific, race), fluids 400–800 ml/h, sodium on long or hot runs. */
  function fuelPlan(min, phase, type) {
    if (min < 60) return null;
    const h = min / 60;
    const race = type === 'race';
    let lo, hi;
    if (min < 90) { lo = 0; hi = 30; }
    else if (phase === 'base') { lo = 40; hi = 60; }
    else if (phase === 'build') { lo = 60; hi = 75; }
    else { lo = 70; hi = 90; }
    if (race) { lo = Math.max(lo, 60); hi = 90; }
    const eatH = Math.max(0, h - 0.5);   // you start eating after ~30-45'
    const gLo = Math.round(lo * eatH / 5) * 5, gHi = Math.round(hi * eatH / 5) * 5;
    const wLo = Math.round(h * 0.5 * 10) / 10, wHi = Math.round(h * 0.75 * 10) / 10;
    const before = (min >= 90
      ? ['2–3 h before: a carb-rich, low-fat, low-fibre meal — e.g. white bread or porridge with honey/jam and a banana, or rice/pasta. Nothing new.',
         "Morning run with no time for a meal: a banana or 2 slices of bread with honey 30–60' before.",
         'Drink 400–500 ml of water in the 2 hours before.']
      : ['A light snack 1–2 h before if you are hungry (banana, slice of bread with honey).', 'A glass of water before you leave.']).map(x => T(x));
    const during = [];
    if (lo === 0) {
      during.push(T("Water: ~400–600 ml per hour, small sips every 10–15'. In the cold, water at home before and after can be enough."));
      during.push(T("Food: optional — one gel or a banana after 45' if you feel hungry or tired."));
    } else {
      during.push(T("Carbs: {lo}–{hi} g per hour from minute 30–45, then a little every 20–30'. Total for this run ≈ {gLo}–{gHi} g.", { lo, hi, gLo, gHi }));
      during.push(T("Water: 500–750 ml per hour (more if hot, less if cold) = about {wLo}–{wHi} L in total. Small sips every 10–15', don't wait until you are thirsty.", { wLo, wHi }));
      if (min >= 120) during.push(T('Salt: add electrolyte tablets/powder to your water (300–600 mg sodium per hour), especially if it is warm or you sweat a lot.'));
      during.push(phase === 'specific' || race
        ? T('Use exactly the food and drinks you plan for race day, at the same rhythm.')
        : T('Train your gut: increase the carbs step by step from one long run to the next. Test products now, never on race day.'));
    }
    const examples = [
      'Gel ≈ 20–25 g carbs', 'Banana ≈ 25 g', 'Cereal or energy bar ≈ 25–40 g', '3 dates ≈ 50 g', 'Fruit purée pouch ≈ 15–20 g',
      '500 ml sports drink ≈ 30–40 g', 'Small boiled salted potatoes or rice cakes (good on long runs when sweet gets too much)',
    ];
    if (gHi >= 60) examples.unshift(hi >= 75 ? 'e.g. per hour: 500 ml sports drink + 1 gel + ½ bar' : 'e.g. per hour: 1 gel + ½ banana, or 500 ml sports drink + 1 gel');
    const after = [
      "Within 30–60': carbs + 20–30 g protein — e.g. chocolate milk, yogurt + banana + muesli, or a ham/cheese sandwich.",
      'Rehydrate: weigh yourself before and after; drink about 1.5 L per kg lost (1 kg lost ≈ 1 L of sweat).',
    ];
    if (min >= 150) after.push('Next meal: a normal, generous meal with carbs (rice, pasta, potatoes) and protein.');
    return { before, during, examples: examples.map(x => T(x)), after: after.map(x => T(x)), carbs: lo ? `${lo}–${hi} g/h` : T('optional'), water: '500–750 ml/h' };
  }

  function guide(s, p, phase) {
    const z = zones(p);
    let steps = s.steps;
    if (!Array.isArray(steps) || !steps.length) {   // sessions edited by hand or by Claude: build a generic guide
      const eff = s.type === 'strength' ? 'strength' : s.type === 'recovery' ? 'recovery' : s.rpe >= 8 ? 'hard' : s.rpe >= 7 ? 'threshold' : s.rpe >= 5 ? 'steady' : 'easy';
      steps = (TYPES[s.type] || {}).football ? [] : [st('Whole session', s.durationMin ? fmtDur(s.durationMin) : '', eff, 'Follow the instructions below.')];
    }
    const used = [...new Set(steps.map(x => x.effort).filter(e => z[e]))].map(e => Object.assign({ key: e }, z[e]));
    const fuelTypes = ['long', 'b2b', 'race'];
    const fuel = (fuelTypes.includes(s.type) || (TYPES[s.type] || {}).run && s.durationMin >= 75) ? fuelPlan(s.durationMin || 0, phase, s.type) : null;
    return { steps, zones: used, why: WHY[s.type] ? T(WHY[s.type]) : '', where: s.where || '', bring: s.bring || '', fuel, notes: s.details || '' };
  }

  // ---------- fitness from Strava history ----------
  /* Evaluates current conditioning from imported activities (all of them, e.g. since July).
   * Only complete weeks before `refDate`'s week are counted. Pure function. */
  function fitness(activities, refDate) {
    const acts = Object.values(activities || {}).filter(a => a && D.valid(a.date));
    if (!acts.length) return null;
    const refMon = D.monday(refDate || D.today());
    const first = acts.reduce((m, a) => (a.date < m ? a.date : m), acts[0].date);
    const weeks = [];
    for (let mon = D.monday(first); mon < refMon; mon = D.add(mon, 7)) {
      const end = D.add(mon, 7);
      const wa = acts.filter(a => a.date >= mon && a.date < end);
      const runs = wa.filter(a => a.kind === 'run');
      weeks.push({
        monday: mon,
        runKm: r1(runs.reduce((s, a) => s + (+a.distanceKm || 0), 0)),
        runs: runs.length,
        longestKm: runs.reduce((m, a) => Math.max(m, +a.distanceKm || 0), 0),
        elev: runs.reduce((s, a) => s + (+a.elevGain || 0), 0),
        footMin: wa.filter(a => a.kind === 'football').reduce((s, a) => s + (+a.movingMin || 0), 0),
        footN: wa.filter(a => a.kind === 'football').length,
        otherMin: wa.filter(a => a.kind === 'cross' || a.kind === 'strength').reduce((s, a) => s + (+a.movingMin || 0), 0),
      });
    }
    if (!weeks.length) return null;
    const last = n => weeks.slice(-n);
    const avg = (arr, f) => arr.length ? arr.reduce((s, x) => s + f(x), 0) / arr.length : 0;
    const w4 = last(4), w8 = last(8), w12 = last(12);
    // typical easy pace: grade-adjusted pace (100 m D+ ≈ 1 km) of runs ≥ 4 km over 12 weeks, 60th percentile (slower side)
    const from12 = w12[0].monday;
    const paces = acts.filter(a => a.kind === 'run' && a.date >= from12 && a.date < refMon && a.distanceKm >= 4 && a.movingMin > 0)
      .map(a => a.movingMin * 60 / (a.distanceKm + (a.elevGain || 0) / 100)).sort((x, y) => x - y);
    let easyPaceSec = null;
    if (paces.length >= 3) easyPaceSec = clamp(Math.round(paces[Math.floor(paces.length * 0.6)] / 5) * 5, 240, 600);
    const months = {};
    for (const w of weeks) { const m = w.monday.slice(0, 7); months[m] = r1((months[m] || 0) + w.runKm); }
    const avg4 = r1(avg(w4, x => x.runKm)), avg12 = r1(avg(w12, x => x.runKm));
    return {
      since: first, until: D.add(refMon, -1), weeks, months,
      totalRunKm: r1(weeks.reduce((s, x) => s + x.runKm, 0)),
      totalRuns: weeks.reduce((s, x) => s + x.runs, 0),
      avg4, avg12,
      runsPerWeek4: r1(avg(w4, x => x.runs)),
      longest8: Math.round(w8.reduce((m, x) => Math.max(m, x.longestKm), 0) * 10) / 10,
      longestAll: Math.round(weeks.reduce((m, x) => Math.max(m, x.longestKm), 0) * 10) / 10,
      footPerWeek4: r1(avg(w4, x => x.footN)),
      footMinPerWeek4: Math.round(avg(w4, x => x.footMin)),
      otherMinPerWeek4: Math.round(avg(w4, x => x.otherMin)),
      easyPaceSec,
      trend: avg12 > 0 ? (avg4 >= avg12 * 1.1 ? 'up' : avg4 <= avg12 * 0.9 ? 'down' : 'stable') : 'stable',
      // suggested starting level for the plan
      suggest: {
        currentWeeklyKm: Math.max(10, Math.round(avg4)),
        longestRecentKm: Math.max(5, Math.round(w8.reduce((m, x) => Math.max(m, x.longestKm), 0))),
        easyPaceSec,
      },
    };
  }

  const PHASES = {
    base:     { label: 'Base',     desc: 'Aerobic foundation: easy volume, hill sprints, strength.' },
    build:    { label: 'Build',    desc: 'Threshold, hills and longer long runs.' },
    specific: { label: 'Specific', desc: 'Race effort, back-to-back long runs, nutrition rehearsal.' },
    taper:    { label: 'Taper',    desc: 'Volume down, a little intensity, arrive fresh.' },
    race:     { label: 'Race week', desc: 'Rest, sleep, carbs. You are ready.' },
  };

  // ---------- language: relabel the shared tables in place (the UI keeps references to them) ----------
  const EN = {
    days: DAYS.slice(), daysLong: DAYS_LONG.slice(),
    types: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.label])),
    phases: Object.fromEntries(Object.entries(PHASES).map(([k, v]) => [k, [v.label, v.desc]])),
  };
  function relabel() {
    EN.days.forEach((d, i) => { DAYS[i] = T(d); });
    EN.daysLong.forEach((d, i) => { DAYS_LONG[i] = T(d); });
    for (const k in EN.types) TYPES[k].label = T(EN.types[k]);
    for (const k in EN.phases) { PHASES[k].label = T(EN.phases[k][0]); PHASES[k].desc = T(EN.phases[k][1]); }
  }

  global.Plan = { D, DAYS, DAYS_LONG, TYPES, PHASES, isRun, fmtDur, fmtPace, defaultState, matchInfo, footballOn, teamRunOn, generate, fitness, zones, guide, weekIndexOf, dayOf, racePaceSec, relabel };
})(typeof window !== 'undefined' ? window : globalThis);
