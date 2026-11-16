# Maynooth Timetable Calendar

Unofficial. Pick your Maynooth University course, untick the modules you don't take, and subscribe to the result in Google, Apple or Outlook calendar. The feed refreshes every day.

## How it works

- `scripts/build-data.js` reads the public [MU timetable](https://timetable.maynoothuniversity.ie) API (no login): the active sync, its weeks, every module's classes week by week, and each course's modules. It writes `public/data/index.json` and one `public/data/m/<module>.json` per module. About 660 small requests, under a minute.
- `src/worker.js` is a Cloudflare Worker. It serves `public/` and builds `/cal.ics?m=CS181:A,CS191&c=CSEA%201` from the module files (`MODULE:GROUP` keeps one group plus the classes with no group).
- `src/lib.js` holds the shared pure logic: period numbers to Irish time, merging multi-hour classes, and writing iCalendar.
- `.github/workflows/deploy.yml` rebuilds the data and deploys daily at 07:30 UTC, after Maynooth's 06:30 sync.

## Develop

```sh
npm install
npm run data   # fetch the live timetable into public/data
npm run dev    # http://localhost:8787
npm test
```

## Deploy

1. Create a free Cloudflare account and an API token from the "Edit Cloudflare Workers" template.
2. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as GitHub repository secrets.
3. Push to `main`, or run the Deploy workflow by hand. The site appears at `https://maynooth-calendar.<your-subdomain>.workers.dev`.

GitHub pauses scheduled workflows in repositories with no activity for 60 days; re-enable it under Actions if the data stops updating.
