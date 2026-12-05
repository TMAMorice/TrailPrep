/* TrailPrep — iPhone Calendar export (.ics), with reminders (VALARM).
 * Pure: builds the file from the generated plan. No server: the user adds the
 * events to the iPhone Calendar app, which then shows the reminder pop-ups.
 */
(function (global) {
  'use strict';

  const T = (s, v) => (global.I18N ? global.I18N.T(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const pad = n => String(n).padStart(2, '0');
  const esc = s => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

  // RFC 5545: lines of max 75 octets, continuation lines start with a space
  function fold(line) {
    const out = [];
    let cur = '', bytes = 0;
    for (const ch of line) {
      const b = new TextEncoder().encode(ch).length;
      if (bytes + b > 73) { out.push(cur); cur = ' '; bytes = 1; }
      cur += ch; bytes += b;
    }
    out.push(cur);
    return out.join('\r\n');
  }

  const stamp = dt => dt.getUTCFullYear() + pad(dt.getUTCMonth() + 1) + pad(dt.getUTCDate()) + 'T' + pad(dt.getUTCHours()) + pad(dt.getUTCMinutes()) + pad(dt.getUTCSeconds()) + 'Z';
  const hm = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
  // floating local time (no time zone): the iPhone shows it at that hour wherever you are
  function local(date, minutes) {
    const [y, mo, d] = date.split('-').map(Number);
    const dt = new Date(y, mo - 1, d, 0, minutes);
    return dt.getFullYear() + pad(dt.getMonth() + 1) + pad(dt.getDate()) + 'T' + pad(dt.getHours()) + pad(dt.getMinutes()) + '00';
  }

  function describe(s, g, Plan, url) {
    const lines = [];
    for (const x of g.steps) {
      const z = g.zones.find(zz => zz.key === x.effort);
      const pace = z && z.pace ? ' ' + Plan.fmtPace(z.pace[0]) + '-' + Plan.fmtPace(z.pace[1]) + '/km' : '';
      lines.push('• ' + x.label + (x.dur ? ' ' + x.dur : '') + (z ? ' — ' + z.name + (z.rpe !== '—' ? ' (RPE ' + z.rpe + ')' : '') + pace : ''));
      if (x.note) lines.push('  ' + x.note);
      if (x.rec) lines.push('  ↺ ' + x.rec);
    }
    if (g.fuel) lines.push('', T('Eat & drink: carbs {c}, water {w}.', { c: g.fuel.carbs, w: g.fuel.water }), g.fuel.during[0]);
    if (g.bring) lines.push('', T('Bring:') + ' ' + g.bring);
    if (!g.steps.length && s.details) lines.push(s.details);
    if (url) lines.push('', T('Details and logging:') + ' ' + url);
    return lines.join('\n');
  }

  /* opts: {from:'YYYY-MM-DD', weeks:0 (= until race), weekdayTime:'18:30', weekendTime:'09:30',
   *        alarmMin:60 (0 = none), evening:true (reminder at 20:00 the day before), strength:false, football:false, url} */
  function build(plan, state, opts, Plan) {
    const o = Object.assign({ weekdayTime: '18:30', weekendTime: '09:30', alarmMin: 60, evening: true, strength: false, football: false, weeks: 0 }, opts);
    const until = o.weeks ? Plan.D.add(o.from, 7 * o.weeks) : '9999-12-31';
    const now = stamp(new Date());
    const ev = [];
    let count = 0;
    for (const w of plan.weeks) {
      for (const d of w.days) {
        if (d.date < o.from || d.date >= until) continue;
        const list = d.sessions.filter(s => Plan.isRun(s) || (o.strength && s.type === 'strength'));
        if (o.football) list.push(...d.football);
        let offset = 0;   // several sessions on one day: one after the other
        for (const s of list) {
          const foot = !!(Plan.TYPES[s.type] || {}).football;
          const isRace = s.type === 'race';
          let start = hm(d.wd >= 5 || isRace ? o.weekendTime : o.weekdayTime);
          if (start == null) start = 18 * 60 + 30;
          if (foot && s.title.includes('·')) { const t = hm(s.title.split('·').pop().trim()); if (t != null) start = t; }
          start += offset;
          const dur = Math.max(20, +s.durationMin || 30);
          offset += dur + 10;
          const g = foot ? { steps: [], zones: [], fuel: null, bring: '' } : Plan.guide(s, state.profile, w.phase);
          const icon = foot ? '⚽' : s.type === 'strength' ? '💪' : isRace ? '🏁' : '🏃';
          const meta = [s.distanceKm && !foot ? '~' + Math.round(s.distanceKm) + ' km' : '', s.rpe ? 'RPE ' + s.rpe : ''].filter(Boolean).join(' · ');
          const lines = [
            'BEGIN:VEVENT',
            'UID:' + s.id + '@trailprep',
            'DTSTAMP:' + now,
            'DTSTART:' + local(d.date, start),
            'DTEND:' + local(d.date, start + dur),
            'SUMMARY:' + esc(icon + ' ' + s.title + (meta ? ' (' + meta + ')' : '')),
            'DESCRIPTION:' + esc(describe(s, g, Plan, o.url)),
            'CATEGORIES:TrailPrep',
          ];
          if (o.url) lines.push('URL:' + o.url);
          if (o.alarmMin > 0) {
            lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(s.title + (meta ? ' — ' + meta : '')), 'TRIGGER:-PT' + Math.round(o.alarmMin) + 'M', 'END:VALARM');
          }
          if (o.evening && !foot) {
            const before = start + (24 * 60 - 20 * 60);   // from 20:00 the day before to the start
            lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(T('Tomorrow:') + ' ' + s.title + (g.fuel ? ' — ' + T('prepare food and drinks') : '')), 'TRIGGER:-PT' + before + 'M', 'END:VALARM');
          }
          lines.push('END:VEVENT');
          ev.push(...lines);
          count++;
        }
      }
    }
    const head = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TrailPrep//Training plan//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:TrailPrep',
      'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];   // subscribed calendar: re-check every 6 h
    const text = [...head, ...ev, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
    return { text, count };
  }

  global.TrailCalendar = { build };
})(typeof window !== 'undefined' ? window : globalThis);
