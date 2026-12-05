# TrailPrep

A training plan for an ultra-trail (70 km, 500 m D+, 26 June 2027, goal 10 h) built **around football**: Friday training and Sunday matches are fixed, and the running is planned around them.

It's a web app (PWA). You install it on the iPhone from Safari with "Add to Home Screen". No Mac and no App Store needed. All data stays on the phone.

## What it does

- **29-week plan** (7 Dec 2026 → 26 Jun 2027), in phases: Base → Build → Specific → Taper → Race week. Every 4th week is a recovery week.
- **Football-aware rules**
  - No running on football days.
  - The day before a match is rest; the day after is rest or recovery.
  - No hard session next to a match when it can be avoided.
  - **Team run every Wednesday of the season** (60', the squad running together). It's fixed like football: edits never remove it, and it's skipped on match days and cancelled-training dates. It counts in the week's running km, so the plan adds fewer easy runs. Those weeks have at most one quality session, and recovery weeks have none. You can change the day and duration, or switch it off, in the Football tab.
  - A match counts as the week's intensity, so there is one less quality session that week.
  - Running volume is reduced in football weeks.
  - **Rule: the long run is always on the weekend.** It's on Saturday by default, even when there's a match on Sunday; it's then capped at 2h30 (adjustable in Settings) and kept easy. Sunday is used only when Saturday is taken (a Saturday match or race) and Sunday has no match. Back-to-backs (Saturday + Sunday) happen only on weekends without football. A weekday is a last resort, if both weekend days are taken.
- **FFF calendar** for ST JACUT ESP 2026-27 is pre-loaded. To update it (cup rounds, rescheduled games), copy the calendar from fff.fr and paste it in *Football → Import*.
- **Preparation races** (Settings): e.g. the 30 km / 700 m D+ trail on 17 Apr 2027.
  - The race replaces that week's long run, and that week's volume is reduced by 20%.
  - Rest the day before and recovery the day after; no intensity or long run within 3 days of the race.
  - The following week's long run is shortened.
  - The app warns about football clashes (e.g. the match the day after the 17 April trail).
- **Session guide**: tap a session to see what to do step by step (warm-up, main part, reps and recoveries, cool-down). Each step shows its effort, target pace (from your easy pace) and how it should feel. You also get why the session matters, where to do it and what to bring. Long runs, races and runs over 75' include an eating & drinking plan: before, carbs and water per hour with totals for that run, salt, food ideas, and recovery after. The Today screen shows your **next run**.
- **iPhone Calendar & reminders** (Settings): exports your runs as an .ics file into the Calendar app. You choose the run times for weekdays and the weekend, a reminder 30'/1h/2h before plus one at 20:00 the evening before, and whether to include strength and football. Each event contains the instructions. Reminders are shown by the Calendar app, so no server is needed. There are two ways to add the runs (iOS can't open a calendar file directly from a home-screen app):
  1. **Subscribed calendar (recommended):** *Save the calendar file*, upload `trailprep.ics` to the repository next to `index.html`, then tap *Subscribe* and turn off "Remove Alerts". The iPhone refreshes it on its own. After the plan changes, upload the file again: there are no duplicates. *Check* tells you whether the file online matches the current plan. Note: the file is public.
  2. **By e-mail:** *Send the file* → Mail → to yourself, then open the attachment → *Add All*. Do it again after changes (delete the old calendar first).
- **Language: English or French** (Settings → Language). *Auto* follows the iPhone's language. Everything switches: screens, sessions, the step-by-step guide, eating tips, warnings, dates, calendar events, and Claude's answers. Edits Claude made earlier stay in the language they were written in.
- **Logging**: done / skipped, duration, distance, RPE and notes. Minutes played are logged for football.
- **Strava sync** (Settings → Strava), with no server: you create your own Strava API app, and its Client ID / Secret stay on the phone.
  - Activities are imported automatically every time the app is opened or comes back on screen (at most once a minute), and matched to the plan. The planned session is filled in (done, duration, distance), and a message says which one, e.g. "✓ Easy run (Tue 8 Dec) filled from Strava: 8.4 km · 48'". The Today screen shows "syncing…" and then when it last synced. Runs match on the same day or ±1 day; *Soccer* matches football; strength matches strength.
  - Manual logs are never overwritten.
  - Unplanned activities show as "not planned" and count in the week's totals and the Claude prompt.
  - The first sync imports the full history since 1 July 2026. From it, *Settings → Me → Fitness from Strava* computes km/week (last 4 and 12 weeks), longest run, typical easy pace (adjusted for climbing), and football and other sports per week. Before the plan starts, the app sets your level from it automatically; afterwards, a button applies it. The same summary goes into the Claude prompt.
  - Backups never contain the Strava keys.
- **Edit the plan**: move a session, remove it, add a run, or make a day a rest day.
- **Coach with Claude**: *Coach → Copy prompt* builds a prompt with your profile, football calendar, the next 3 weeks and your last 21 days of logs. Paste it into Claude, then paste Claude's answer back. The app previews the changes, applies them, and can undo them.

## Put it on your iPhone (free, about 10 minutes, from Windows)

The app must be served over HTTPS. The simplest free option is **GitHub Pages**, and you don't need git:

1. Create a free account on <https://github.com>.
2. **New repository**, named `trailprep`, set to *Public* (GitHub Pages is free for public repos; your training data is not in the code, it stays on your phone).
3. In the repo: **Add file → Upload files**. Drag in everything inside this folder (`index.html`, `manifest.webmanifest`, `sw.js`, and the folders `css`, `js` and `icons`; `test` is optional). Click **Commit**.
4. Go to **Settings → Pages**. Set *Source* to "Deploy from a branch", *Branch* to `main` / `(root)`, and click **Save**.
5. After about a minute the site is at `https://<your-username>.github.io/trailprep/`.
6. On the iPhone, open that link in **Safari**, tap **Share → Add to Home Screen**.

Alternative: <https://app.netlify.com/drop>. Drag this folder onto the page; you need a free account to keep the site.

### Updating the app later
Upload the changed files again. Use the same new number in three places: `VERSION` in `sw.js` (e.g. `trailprep-v9`), the `?v=9` tags in `index.html` and `sw.js`, and `APP_VERSION` in `js/app.js`. That number shows at the bottom of Settings, so you can see which version the phone runs. The app checks for updates each time it comes back on screen and reloads itself. Your data is not affected.

### Backups
*Settings → Export backup* saves a JSON file (to Files, AirDrop, email…). *Import backup* restores it. Do this from time to time: if you delete the app from the home screen, iOS deletes its data too.

## Run it on the PC

```powershell
python -m http.server 8765 --directory "C:\Users\amorice\Documents\TrailPrep"
```
Then open <http://127.0.0.1:8765/>. Tests are at <http://127.0.0.1:8765/test/tests.html>.

## Files

| File | Role |
|---|---|
| `js/plan.js` | Plan engine (phases, volumes, placement around football, session templates) |
| `js/fff.js` | Parser for a calendar copied from fff.fr |
| `js/strava.js` | Strava login, activity import, matching activities to planned sessions |
| `js/app.js` | UI, logging, edits, Claude prompt / answer |
| `js/i18n.js` | French translations (the English text is the key) |
| `js/calendar.js` | iPhone Calendar export (.ics) with reminders |
| `css/app.css` | Styles (light and dark) |
| `sw.js`, `manifest.webmanifest` | Offline mode and home-screen install |
| `test/` | Automated checks and a 390 px phone preview |

## Connecting Strava

1. Deploy the app first (GitHub Pages), because Strava needs its address.
2. On <https://www.strava.com/settings/api> create an application:
   - **Website**: the app URL.
   - **Authorization Callback Domain**: just the domain, e.g. `yourname.github.io`.
3. In the app, go to Settings → Strava. Paste the Client ID and Client Secret, then tap **Connect with Strava** and allow access to your activities.
4. If Strava opens in Safari instead of in the app, the page shows a code. Copy it, open TrailPrep from the home screen, and go to Settings → Strava → *Connection code* → **Finish connection**.

Apple Watch runs reach Strava through the Strava iPhone app (it can import workouts from Apple Health automatically). COROS and Suunto sync to Strava from their own apps.

## Next steps

- **Real Claude connector (MCP)**: a small server (e.g. a free Cloudflare Worker) would expose your plan to Claude as a custom connector. You'd just say "extra match Wednesday, calf sore" and Claude would update the plan directly, without copy-paste.
- Heart-rate zones once you have the new watch.
