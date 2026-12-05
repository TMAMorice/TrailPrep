/* TrailPrep — Strava connection (no server).
 * Uses the user's own Strava API application ("single player"): Client ID + Secret are
 * typed in Settings and stored on the phone only. Strava's OAuth and API endpoints allow
 * CORS, so the app talks to Strava directly.
 */
(function (global) {
  'use strict';
  const AUTH = 'https://www.strava.com/oauth/authorize';
  const TOKEN = 'https://www.strava.com/oauth/token';
  const DEAUTH = 'https://www.strava.com/oauth/deauthorize';
  const API = 'https://www.strava.com/api/v3';
  const T = (s, v) => (global.I18N ? global.I18N.T(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const RUN_TYPES = ['easy', 'recovery', 'long', 'b2b', 'quality', 'shakeout', 'race', 'teamrun'];

  function redirectUri() { return location.origin + location.pathname; }

  function authUrl(clientId) {
    const q = new URLSearchParams({
      client_id: clientId, response_type: 'code', redirect_uri: redirectUri(),
      approval_prompt: 'auto', scope: 'read,activity:read_all', state: 'trailprep',
    });
    return AUTH + '?' + q.toString();
  }

  async function tokenRequest(params) {
    let r;
    try {
      r = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
    } catch (e) { throw new Error(T('No connection to Strava')); }
    if (!r.ok) {
      let msg = T('Strava refused the request ({s})', { s: r.status });
      if (r.status === 400 || r.status === 401) msg += ' — ' + T('check the Client ID / Secret, or reconnect');
      throw new Error(msg);
    }
    return r.json();
  }

  async function exchange(cfg, code) {
    const j = await tokenRequest({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, grant_type: 'authorization_code' });
    return {
      accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: j.expires_at,
      athlete: j.athlete ? [j.athlete.firstname, j.athlete.lastname].filter(Boolean).join(' ') : '',
    };
  }

  async function ensureToken(cfg) {
    if (!cfg.refreshToken) throw new Error(T('Not connected to Strava'));
    if (cfg.accessToken && cfg.expiresAt && cfg.expiresAt - 300 > Date.now() / 1000) return cfg;
    const j = await tokenRequest({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: cfg.refreshToken, grant_type: 'refresh_token' });
    cfg.accessToken = j.access_token; cfg.refreshToken = j.refresh_token; cfg.expiresAt = j.expires_at;
    return cfg;
  }

  function kindOf(sport) {
    if (['Run', 'TrailRun', 'VirtualRun'].includes(sport)) return 'run';
    if (sport === 'Soccer') return 'football';
    if (['WeightTraining', 'Workout', 'Crossfit', 'HighIntensityIntervalTraining', 'Pilates', 'Yoga'].includes(sport)) return 'strength';
    return 'cross';   // Ride, Swim, Hike, Walk, Elliptical, Rowing…
  }

  function mapActivity(a) {
    const sport = a.sport_type || a.type || 'Workout';
    return {
      id: String(a.id),
      date: String(a.start_date_local || a.start_date).slice(0, 10),
      sport, kind: kindOf(sport),
      name: String(a.name || sport).slice(0, 80),
      distanceKm: Math.round((a.distance || 0) / 100) / 10,
      movingMin: Math.round((a.moving_time || 0) / 60),
      elevGain: Math.round(a.total_elevation_gain || 0),
      avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
    };
  }

  async function fetchActivities(cfg, afterEpoch) {
    await ensureToken(cfg);
    const out = [];
    for (let page = 1; page <= 12; page++) {   // up to 1200 activities (history import since July)
      const q = new URLSearchParams({ after: String(Math.floor(afterEpoch)), per_page: '100', page: String(page) });
      let r;
      try { r = await fetch(API + '/athlete/activities?' + q, { headers: { Authorization: 'Bearer ' + cfg.accessToken } }); }
      catch (e) { throw new Error(T('No connection to Strava')); }
      if (r.status === 401) throw new Error(T('Strava access expired or missing "activities" permission — reconnect'));
      if (r.status === 429) throw new Error(T('Strava rate limit reached — try again in 15 minutes'));
      if (!r.ok) throw new Error(T('Strava error {s}', { s: r.status }));
      const list = await r.json();
      list.forEach(a => out.push(mapActivity(a)));
      if (list.length < 100) break;
    }
    return out;
  }

  async function deauthorize(cfg) {
    if (!cfg.accessToken) return;
    try { await fetch(DEAUTH, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ access_token: cfg.accessToken }) }); }
    catch (e) { /* best effort */ }
  }

  // ---- matching activities to planned sessions (pure, testable) ----
  function candidates(a, d) {
    if (!d) return [];
    if (a.kind === 'run') return d.sessions.filter(s => RUN_TYPES.includes(s.type));
    if (a.kind === 'football') return d.football;
    if (a.kind === 'strength') return d.sessions.filter(s => s.type === 'strength');
    return d.sessions.filter(s => s.type === 'cross');
  }

  /* Links each unlinked activity to a planned session (same day, or ±1 day for runs)
   * and logs it as done unless the user already logged it by hand.
   * dayFor(date) -> {date, wd, football:[], sessions:[]} or null. Returns how many sessions were logged. */
  function matchAll(state, dayFor, DAYS) {
    let logged = 0;
    const acts = Object.values(state.activities || {}).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const taken = new Set(acts.map(a => a.sessionId).filter(Boolean));
    for (const a of acts) {
      if (a.sessionId) continue;
      const offsets = a.kind === 'run' ? [0, -1, 1] : [0];
      let target = null, off = 0;
      for (const o of offsets) {
        const d = dayFor(addDays(a.date, o));
        let c = candidates(a, d).filter(s => !taken.has(s.id) && !(state.logs[s.id] && state.logs[s.id].status === 'skipped'));
        if (o !== 0) c = c.filter(s => !state.logs[s.id]);
        if (c.length) {
          c.sort((x, y) => Math.abs((x.durationMin || 0) - a.movingMin) - Math.abs((y.durationMin || 0) - a.movingMin));
          target = c[0]; off = o; break;
        }
      }
      if (!target) continue;
      a.sessionId = target.id;
      taken.add(target.id);
      const existing = state.logs[target.id];
      if (existing) { existing.activityId = a.id; continue; }
      const wd = (new Date(a.date + 'T12:00:00').getDay() + 6) % 7;
      state.logs[target.id] = {
        status: 'done', durationMin: a.movingMin,
        distanceKm: a.kind === 'run' ? a.distanceKm : undefined,
        rpe: target.rpe || 3,
        note: 'Strava: ' + a.name + (off ? ' ' + T('(done on {d})', { d: DAYS[wd] }) : ''),
        source: 'strava', activityId: a.id, at: new Date().toISOString(),
      };
      logged++;
    }
    return logged;
  }

  function addDays(s, n) {
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d + n, 12);
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }

  global.Strava = { authUrl, redirectUri, exchange, ensureToken, fetchActivities, deauthorize, mapActivity, matchAll, kindOf };
})(typeof window !== 'undefined' ? window : globalThis);
