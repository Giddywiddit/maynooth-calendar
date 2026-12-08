import assert from 'node:assert/strict';
import test from 'node:test';
import { dedupe, dublinToUtc, inGroup, moduleName, parseSelection, slug, toIcs, uidOf, weekEvents } from '../src/lib.js';

const cls = (name, extra = {}) => ({
  substitution: false,
  examination: false,
  canceled: false,
  name,
  abbreviation: name.split('/')[0],
  location: 'JHL2',
  hosts: [],
  extension: { group: null, link: null },
  ...extra,
});

test('dublinToUtc handles Irish winter and summer time', () => {
  assert.equal(new Date(dublinToUtc('2026-11-16', 9)).toISOString(), '2026-11-16T09:00:00.000Z');
  assert.equal(new Date(dublinToUtc('2026-09-21', 9)).toISOString(), '2026-09-21T08:00:00.000Z');
  // The day after the clocks go back (25 Oct 2026).
  assert.equal(new Date(dublinToUtc('2026-10-26', 13)).toISOString(), '2026-10-26T13:00:00.000Z');
});

test('weekEvents dates each day from the Monday and merges consecutive periods', () => {
  const grid = {
    days: {
      Monday: { classes: { 1: [cls('CS181/L1')], 2: [cls('CS181/L1')], 4: [cls('CS181/L1')] } },
      Wednesday: { classes: { 5: [cls('MT101/T1', { location: 'LH1', extension: { group: 'B', link: 'MT101' } })] } },
    },
  };
  const evs = weekEvents(grid, '2026-11-16');
  const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
  assert.deepEqual(
    evs.map((e) => [e.name, iso(e.start), iso(e.end), e.group]),
    [
      ['CS181/L1', '2026-11-16T09:00', '2026-11-16T11:00', null],
      ['CS181/L1', '2026-11-16T12:00', '2026-11-16T13:00', null],
      ['MT101/T1', '2026-11-18T13:00', '2026-11-18T14:00', 'B'],
    ],
  );
  assert.equal(evs[2].module, 'MT101');
});

test('weekEvents keeps parallel groups in the same period apart', () => {
  const grid = { days: { Monday: { classes: { 1: [cls('SK1051/L1/A'), cls('SK1051/L1/B', { location: 'RW.01' })], 2: [cls('SK1051/L1/A')] } } } };
  const evs = weekEvents(grid, '2026-11-16');
  assert.deepEqual(
    evs.map((e) => [e.name, (e.end - e.start) / 36e5]),
    [
      ['SK1051/L1/A', 2],
      ['SK1051/L1/B', 1],
    ],
  );
});

test('parseSelection and inGroup', () => {
  assert.deepEqual(parseSelection('CS181:A, CS191,,MT101:'), [
    { module: 'CS181', group: 'A' },
    { module: 'CS191', group: null },
    { module: 'MT101', group: null },
  ]);
  assert.deepEqual(parseSelection(null), []);
  assert.ok(inGroup({ g: 'A' }, 'A'));
  assert.ok(!inGroup({ g: 'B' }, 'A'));
  assert.ok(inGroup({}, 'A'), 'classes without a group are for everyone');
  assert.ok(inGroup({ g: 'B' }, null), 'no group chosen keeps every group');
});

test('moduleName falls back to the main module for tutorials and labs', () => {
  const names = { MT382A: 'History Of Mathematics' };
  assert.equal(moduleName(names, 'MT382A'), 'History Of Mathematics');
  assert.equal(moduleName(names, 'MT382A_tut'), 'History Of Mathematics');
  assert.equal(moduleName(names, 'CS181'), '');
});

test('slug makes file-safe names', () => {
  assert.equal(slug('CS181_prac'), 'CS181_prac');
  assert.equal(slug('ADF6/ADG600'), 'ADF6~2fADG600');
});

test('toIcs writes valid escaped, folded events', () => {
  const s = Date.UTC(2026, 10, 16, 9);
  const ics = toIcs(
    [
      { n: 'CS181/L1', t: 'Graph Theory', l: 'ARTS, ANNEX; TH', s, e: s + 36e5 },
      { n: 'X'.repeat(100), s, e: s + 36e5, x: 1 },
    ],
    { name: 'CSEA 1 timetable', updated: s },
  );
  const lines = ics.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.equal(lines.at(-2), 'END:VCALENDAR');
  assert.ok(lines.includes('DTSTART:20261116T090000Z'));
  assert.ok(lines.includes('DTEND:20261116T100000Z'));
  assert.ok(lines.includes('LOCATION:ARTS\\, ANNEX\\; TH'));
  assert.ok(lines.includes('SUMMARY:CS181/L1 · Graph Theory'));
  assert.ok(lines.includes('STATUS:CANCELLED'));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 2);
  for (const line of lines) assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line}`);
  assert.ok(lines.some((l) => l.startsWith(' ')), 'long summary is folded');
});

test('weekEvents does not merge a cancelled hour into a class going ahead', () => {
  const grid = { days: { Monday: { classes: { 1: [cls('CS181/L1', { canceled: true })], 2: [cls('CS181/L1')] } } } };
  const events = weekEvents(grid, '2026-11-16');
  assert.deepEqual(events.map((e) => [e.canceled, new Date(e.start).toISOString().slice(11, 16), new Date(e.end).toISOString().slice(11, 16)]), [
    [true, '09:00', '10:00'],
    [false, '10:00', '11:00'],
  ]);
});

test('dedupe keeps one copy of a class that reaches a feed twice', () => {
  const shared = { n: 'AC324/AC524/AC624 L1', l: 'CB9', s: Date.UTC(2026, 8, 23, 10), e: Date.UTC(2026, 8, 23, 11) };
  const other = { ...shared, l: 'CB1' };
  assert.deepEqual(dedupe([shared, { ...shared }, other]), [shared, other]);
  assert.equal(uidOf(shared), '20260923T100000Z-AC324~2fAC524~2fAC624~20L1-CB9@maynooth-calendar');
});
