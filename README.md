# Maynooth Timetable Calendar

Your Maynooth University timetable in Google, Apple or Outlook calendar. Subscribe once and it keeps itself up to date.

**Use it:** [maynooth-calendar.gidz.workers.dev](https://maynooth-calendar.gidz.workers.dev)

1. Find your course. For broad courses like Science (MH201), pick your subjects too.
2. Untick the modules you don't take, and pick your group where a module is split.
3. Add it to Google Calendar, Apple Calendar or Outlook, or copy the link.

No account, no sign-in, nothing to install. The timetable is refreshed every morning, and your calendar app picks up changes on its own schedule (Google can take up to a day).

Unofficial student project, not affiliated with Maynooth University. Times come from the public [MU timetable](https://timetable.maynoothuniversity.ie); check it if something looks wrong.

## How it works

```
GitHub Actions, daily 07:30 UTC
  └─ scripts/build-data.js ── MU timetable API ──► public/data/*.json
  └─ wrangler deploy ──► Cloudflare Worker

Browser ──► /             static picker page (public/)
Calendar app ──► /cal.ics?m=…   feed built on request from the module files
```

| Part | What it does |
|---|---|
| `scripts/build-data.js` | Reads the MU timetable API (no login): the active sync, its weeks, each module's classes week by week, and each course's modules. Writes `public/data/index.json` plus one `public/data/m/<module>.json` per module. About 660 requests, under a minute. |
| `src/worker.js` | Cloudflare Worker. Serves `public/` and builds the iCalendar feed at `/cal.ics`. |
| `src/lib.js` | Pure logic shared by both: timetable periods to Irish time, merging multi-hour classes, writing iCalendar. Covered by `test/lib.test.js`. |
| `names/*.json` | Module and subject titles. The timetable data has no titles, so these are filled in by hand from course pages. |
| `.github/workflows/deploy.yml` | Tests, rebuilds the data and deploys, daily and on every push to `main`. |

### Feed URL

```
/cal.ics?m=CS181:A,CS191&c=CSEA%201
```

| Parameter | Meaning |
|---|---|
| `m` | Comma-separated modules, at most 60. `MODULE:GROUP` keeps one group plus the classes that have no group. |
| `c` | Course code. Only used to name the calendar. |

## Develop

Needs Node.js 22 or newer.

```sh
npm install
npm run data   # fetch the live timetable into public/data
npm run dev    # http://localhost:8787
npm test
```

## Self-hosting

Only needed to run your own copy; using the site above needs none of this.

1. Create a free Cloudflare account and an API token from the "Edit Cloudflare Workers" template.
2. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as GitHub repository secrets.
3. Push to `main`, or run the Deploy workflow by hand. The site appears at `https://maynooth-calendar.<your-subdomain>.workers.dev`.

GitHub pauses scheduled workflows in repositories with no activity for 60 days. If the data stops updating, re-enable the workflow under Actions.
