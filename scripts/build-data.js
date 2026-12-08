// Downloads Maynooth's public timetable and writes public/data/:
//   index.json      courses, their modules, and each module's groups
//   m/<module>.json every class of that module for the year
//
// Maynooth syncs its timetable once a day (06:30 UTC), so this runs daily after that.
//
//   node scripts/build-data.js

import fs from 'node:fs';
import path from 'node:path';
import { periodHour, slug, subjectOf, weekEvents } from '../src/lib.js';

const API = 'https://timetable.maynoothuniversity.ie/api/';
const OUT = path.join(import.meta.dirname, '..', 'public', 'data');
const PARALLEL = 4; // keep the load on Maynooth's server small

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SMALL_WORDS = new Set(['and', 'of', 'for', 'the', 'na']);
const titleCase = (s) =>
  s.toLowerCase().replace(/[\p{L}'-]+/gu, (w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1)));

async function call(method, params = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'maynooth-calendar (unofficial student calendar feed)' },
        body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (body.error) throw new Error(JSON.stringify(body.error));
      return body.result;
    } catch (err) {
      if (attempt === 3) throw new Error(`${method} failed: ${err.message}`);
      await sleep(3000 * attempt);
    }
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return out;
}

const syncId = await call('App.Admin.Read_Sync_Active');
const weeks = await call('App.Timetable.Read_Period_Week', { syncId });
console.log(`sync ${syncId}, ${weeks.length} weeks`);

const byModule = new Map();
await mapLimit(weeks, PARALLEL, async (w) => {
  const [grid] = await call('App.Module.Read_Timetable', { syncId, period: `__w.${w.prd_week}` });
  // Times come from period numbers; stop if Maynooth ever changes what a period means.
  for (const [p, cue] of Object.entries(grid.cues.periods)) {
    if (cue.from !== `${String(periodHour(p)).padStart(2, '0')}:00`) throw new Error(`period ${p} starts at ${cue.from}`);
  }
  for (const ev of weekEvents(grid, w.prd_week_start_date.slice(0, 10))) {
    if (!byModule.has(ev.module)) byModule.set(ev.module, []);
    byModule.get(ev.module).push(ev);
  }
});

const rawCourses = await call('App.Department.Read_Course', { syncId });
const courses = await mapLimit(rawCourses, PARALLEL, async (c) => {
  const modules = await call('App.Department.Read_Module', { syncId, courses: [c.crs_code] });
  return {
    c: c.crs_code,
    n: c.crs_name.replace(/\s+/g, ' ').trim(),
    // Modules with no classes all year would only add noise.
    m: modules.map((x) => x.tmt_module).filter((m) => byModule.has(m)),
  };
});

// Subjects are module code prefixes (CS, MT, EP...), which is how students
// know them. Each is named after the department most of its modules belong to.
const rawDepartments = await call('App.Department.Read_Department', { syncId });
const departmentOf = new Map();
await mapLimit(rawDepartments, PARALLEL, async (d) => {
  for (const x of await call('App.Department.Read_Module', { syncId, departments: [d.dpt_code] })) departmentOf.set(x.tmt_module, d.dpt_name);
});
const votes = new Map(); // prefix -> Map(department -> count)
for (const module of byModule.keys()) {
  const prefix = subjectOf(module);
  if (!votes.has(prefix)) votes.set(prefix, new Map());
  const dept = departmentOf.get(module);
  if (dept) votes.get(prefix).set(dept, (votes.get(prefix).get(dept) || 0) + 1);
}
// Departments can hold several subjects (Physics has EP and MP), so known
// subjects use the names from the MH201 course page instead.
const SUBJECT_NAMES = {
  BI: 'Biology',
  CH: 'Chemistry',
  CS: 'Computer Science',
  DS: 'Data Science',
  EE: 'Engineering Science',
  EP: 'Experimental Physics',
  MP: 'Mathematical Physics',
  MT: 'Mathematics',
  ST: 'Statistics',
};
const subjects = {};
for (const [prefix, counts] of votes) {
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  subjects[prefix] = SUBJECT_NAMES[prefix] || (top ? titleCase(top[0]) : '');
}

// Some subjects are exact module lists from the MH201 course page
// (names/subjects.json), e.g. Pure and Applied Maths. A module can be in
// several (Number Theory is in both, Pure includes some ST modules). It keeps
// its code-letter subject unless a list with the same letters claims it, so a
// Pure MT module leaves plain Mathematics but ST301 stays in Statistics too.
const streams = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'names', 'subjects.json'), 'utf8'));
const moduleSubjects = {};
for (const module of byModule.keys()) {
  const base = module.split('_')[0];
  const listed = Object.keys(streams).filter((key) => streams[key].modules.includes(base));
  if (!listed.length) continue;
  const own = subjectOf(module);
  moduleSubjects[module] = listed.some((key) => key.startsWith(`${own}-`)) ? listed : [own, ...listed];
}
for (const [key, { name }] of Object.entries(streams)) subjects[key] = name;

// Selections in calendar links are "MODULE:GROUP,MODULE", so these characters can't appear in codes.
for (const [module, events] of byModule) {
  for (const s of [module, ...events.map((e) => e.group || '')]) {
    if (/[,:]/.test(s)) throw new Error(`unexpected "," or ":" in ${JSON.stringify(s)}`);
  }
}

// A nearly empty timetable (between academic years, or a broken sync) would wipe every subscriber's calendar on
// deploy. Stop instead, so the last good data stays live. A normal year has about 2,000 modules and 60,000 classes.
const total = [...byModule.values()].reduce((n, e) => n + e.length, 0);
const MIN_MODULES = 200;
const MIN_CLASSES = 5000;
if ((byModule.size < MIN_MODULES || total < MIN_CLASSES) && !process.env.ALLOW_SMALL_TIMETABLE) {
  throw new Error(`only ${byModule.size} modules and ${total} classes (expected at least ${MIN_MODULES} and ${MIN_CLASSES}); not publishing. Set ALLOW_SMALL_TIMETABLE=1 to publish anyway.`);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'm'), { recursive: true });

const groups = {};
for (const [module, events] of byModule) {
  events.sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
  const g = [...new Set(events.map((e) => e.group).filter(Boolean))].sort();
  if (g.length) groups[module] = g;
  const compact = events.map((e) => ({ n: e.name, g: e.group || undefined, l: e.location || undefined, s: e.start, e: e.end, x: e.canceled ? 1 : undefined }));
  fs.writeFileSync(path.join(OUT, 'm', `${slug(module)}.json`), JSON.stringify(compact));
}

const index = {
  updated: Date.now(),
  courses: courses.filter((c) => c.m.length).sort((a, b) => a.n.localeCompare(b.n)),
  groups,
  subjects,
  moduleSubjects,
  // Module titles aren't in the timetable data; names/modules.json is filled in by hand.
  names: JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'names', 'modules.json'), 'utf8')),
};
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));

console.log(`${index.courses.length} courses, ${byModule.size} modules, ${total} classes -> ${path.relative(process.cwd(), OUT)}`);
