// Pure helpers shared by the daily data build (Node) and the calendar Worker.

const DAYS = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4, Saturday: 5, Sunday: 6 };

// Maynooth's grid uses one-hour periods: period 1 is 09:00, period 2 is 10:00...
export const periodHour = (period) => 8 + Number(period);

// The letters a module code starts with name its subject: CS181 -> CS.
export const subjectOf = (module) => (module.match(/^[A-Za-z]+/) || [''])[0].toUpperCase();

// Tutorials and labs are separate modules ("MT382A_tut") that share the main module's name.
export const moduleName = (names, module) => names[module] || names[module.split('_')[0]] || '';

// Module codes can contain characters that don't belong in a file name ("ADF6/ADG600").
export const slug = (s) => s.replace(/[^A-Za-z0-9_-]/g, (c) => `~${c.charCodeAt(0).toString(16)}`);

const DUBLIN = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Dublin',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

// Irish wall-clock time to a UTC timestamp, so summer time is handled once here.
export function dublinToUtc(date, hour) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour);
  const p = Object.fromEntries(DUBLIN.formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const asLocal = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute);
  return guess - (asLocal - guess);
}

function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// One week's grid from the API to a list of classes. A two-hour class is listed
// in two consecutive periods, so those are merged into one event.
export function weekEvents(grid, monday) {
  const out = [];
  for (const [day, { classes }] of Object.entries(grid.days)) {
    const date = addDays(monday, DAYS[day]);
    const open = new Map(); // same class in the previous period, by key
    const periods = Object.keys(classes).map(Number).sort((a, b) => a - b);
    for (const period of periods) {
      for (const c of classes[period]) {
        // Cancelled is part of the key, so a cancelled hour never merges into a class that is going ahead.
        const key = [c.abbreviation, c.name, c.extension.group, c.location, c.canceled].join('\u0000');
        const prev = open.get(key);
        if (prev && prev.to === period) {
          prev.to = period + 1;
          continue;
        }
        const ev = { module: c.abbreviation, name: c.name, group: c.extension.group, location: c.location, canceled: c.canceled, date, from: period, to: period + 1 };
        open.set(key, ev);
        out.push(ev);
      }
    }
  }
  return out.map(({ date, from, to, ...ev }) => ({
    ...ev,
    start: dublinToUtc(date, periodHour(from)),
    end: dublinToUtc(date, periodHour(to)),
  }));
}

// "CS181:A,CS191" -> [{ module: 'CS181', group: 'A' }, { module: 'CS191', group: null }]
export function parseSelection(param) {
  return (param || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const i = s.indexOf(':');
      return i < 0 ? { module: s, group: null } : { module: s.slice(0, i), group: s.slice(i + 1) || null };
    });
}

// Classes with no group (whole-module lectures) are always kept.
export const inGroup = (event, group) => !group || !event.g || event.g === group;

// ---------- iCalendar ----------

const escapeText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

const icsTime = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// One class's calendar UID: its start, name and room. Calendar apps use it to match an event across refreshes.
export const uidOf = (ev) => `${icsTime(ev.s)}-${slug(ev.n)}-${slug(ev.l || '')}@maynooth-calendar`;

// The same class can reach one feed twice: a class shared by several module codes ("AC324/AC524/AC624 L1"),
// or lectures of a module picked with two groups. Calendar apps drop or reject repeated UIDs, so keep the first.
export function dedupe(events) {
  const seen = new Set();
  return events.filter((ev) => {
    const uid = uidOf(ev);
    if (seen.has(uid)) return false;
    seen.add(uid);
    return true;
  });
}

// RFC 5545: lines over 75 octets continue on the next line after a space.
const encoder = new TextEncoder();
function fold(line) {
  const parts = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = encoder.encode(ch).length;
    if (bytes + n > (parts.length ? 74 : 75)) {
      parts.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

// events: [{ n: name, t?: module title, l: location, s: startMs, e: endMs, x?: canceled }]
export function toIcs(events, { name, updated }) {
  const stamp = icsTime(updated);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//maynooth-calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    'X-WR-TIMEZONE:Europe/Dublin',
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
  ];
  for (const ev of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uidOf(ev)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsTime(ev.s)}`,
      `DTEND:${icsTime(ev.e)}`,
      `SUMMARY:${escapeText(ev.t ? `${ev.n} · ${ev.t}` : ev.n)}`,
    );
    if (ev.l) lines.push(`LOCATION:${escapeText(ev.l)}`);
    if (ev.x) lines.push('STATUS:CANCELLED');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
