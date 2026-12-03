/* TrailPrep — parser for a calendar copied from the FFF website (fff.fr / district sites).
 * Accepts text like:
 *   dim 06 déc 2026 - 15h00
 *   District 2 - Senior Journée 9
 *   PLUHERLIN LA GENT
 *   PLUHERLIN LA GENT
 *   15:00
 *   ST JACUT ESP
 *   ST JACUT ESP
 * and also simple lines such as "13/12/2026 vs Rieux".
 */
(function (global) {
  'use strict';

  const MONTHS = { jan: 1, fev: 2, mar: 3, avr: 4, mai: 5, jui: 6, juil: 7, aou: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const strip = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function monthNum(tok) {
    const t = strip(tok).replace(/\.$/, '');
    if (t.startsWith('juil')) return 7;
    if (t.startsWith('juin')) return 6;
    if (t.startsWith('mars')) return 3;
    return MONTHS[t.slice(0, 3)] || null;
  }

  const LONG_RE = /^(?:lun|mar|mer|jeu|ven|sam|dim)[a-z.]*\s+(\d{1,2})(?:er)?\s+([a-zA-ZÀ-ſ.]+)\s+(\d{4})(?:\s*[-–]\s*(\d{1,2})\s*h\s*(\d{2})?)?/i;
  const NUM_RE = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})(?:\s+(\d{1,2})[h:](\d{2}))?\s*(.*)$/;
  const MONTH_ONLY = /^(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)$/i;
  const NOT_TEAM = /^[\d\s:h\-–]+$/i;   // scores ("13"), kick-off times ("15:00"), dashes
  const ACRONYMS = new Set(['FC', 'JA', 'SA', 'CSSG', 'CSM', 'AS', 'US', 'ES', 'SC', 'CS', 'GJ', 'AC', 'RC', 'ESP']);

  function pretty(name) {
    return name.split(/\s+/).map(w => {
      if (ACRONYMS.has(w.toUpperCase()) && w.toUpperCase() !== 'ESP') return w.toUpperCase();
      if (/^\d+$/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).join(' ');
  }

  const pad = n => String(n).padStart(2, '0');
  function iso(d, m, y) {
    y = +y; if (y < 100) y += 2000;
    if (!m || +d < 1 || +d > 31) return null;
    return y + '-' + pad(m) + '-' + pad(d);
  }

  function parse(text, teamKey) {
    const key = strip(teamKey || '').toUpperCase().trim();
    const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const chunks = [];
    let cur = null;
    for (const line of lines) {
      const m = line.match(LONG_RE);
      if (m) {
        const date = iso(m[1], monthNum(m[2]), m[3]);
        if (date) {
          cur = { date, time: m[4] ? pad(m[4]) + ':' + (m[5] || '00') : '', lines: [] };
          chunks.push(cur);
          continue;
        }
      }
      const n = line.match(NUM_RE);
      if (n) {
        const date = iso(n[1], +n[2], n[3]);
        if (date) {
          cur = { date, time: n[4] ? pad(n[4]) + ':' + n[5] : '', lines: [], simple: n[6] || '' };
          chunks.push(cur);
          continue;
        }
      }
      if (cur && !MONTH_ONLY.test(line)) cur.lines.push(line);
    }

    const out = [];
    for (const c of chunks) {
      if (c.simple !== undefined && c.lines.length === 0) {
        out.push({ date: c.date, time: c.time, label: c.simple, comp: '' });
        continue;
      }
      const comp = c.lines[0] || '';
      const teams = [];
      for (const l of c.lines.slice(1)) {
        if (NOT_TEAM.test(l)) continue;
        if (teams[teams.length - 1] === l) continue;
        teams.push(l);
      }
      const [home = '', away = ''] = teams;
      let label;
      if (key && strip(home).toUpperCase().includes(key)) label = 'vs ' + pretty(away);
      else if (key && strip(away).toUpperCase().includes(key)) label = '@ ' + pretty(home);
      else label = [pretty(home), pretty(away)].filter(Boolean).join(' – ');
      if (/coupe|troph/i.test(comp)) label += ' (cup)';
      out.push({ date: c.date, time: c.time, label: label.trim(), comp });
    }
    // de-duplicate by date (keep the last one)
    const byDate = new Map();
    out.forEach(o => byDate.set(o.date, o));
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  global.FFF = { parse };
})(typeof window !== 'undefined' ? window : globalThis);
