import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../src/worker.js';

// The Worker reads public/data/ through the ASSETS binding; here that is a map of file to JSON.
const env = (files) => ({
  ASSETS: {
    fetch: async (url) => {
      const path = new URL(url).pathname.replace(/^\/data\//, '');
      return path in files ? new Response(JSON.stringify(files[path])) : new Response('not found', { status: 404 });
    },
  },
});
const lecture = { n: 'AC324/AC524/AC624 L1', l: 'CB9', s: Date.UTC(2026, 8, 23, 10), e: Date.UTC(2026, 8, 23, 11) };
const tutorialA = { n: 'AC324 T1', g: 'A', l: 'CB1', s: Date.UTC(2026, 8, 24, 10), e: Date.UTC(2026, 8, 24, 11) };
const tutorialB = { ...tutorialA, g: 'B', l: 'CB2' };
const data = {
  'index.json': { updated: Date.UTC(2026, 8, 1), names: { AC324: 'Accounting' } },
  'm/AC324.json': [lecture, tutorialA, tutorialB],
  'm/AC524.json': [lecture],
};
const get = (query, files = data) => worker.fetch(new Request(`https://example.test/cal.ics?${query}`), env(files));
const events = (body) => body.split('BEGIN:VEVENT').length - 1;

test('a class shared by two picked modules appears once', async () => {
  const res = await get('m=AC324:A,AC524&c=X');
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.equal(events(body), 2); // the shared lecture once, and tutorial group A
  assert.match(body, /CB1/);
  assert.doesNotMatch(body, /CB2/);
});

test('a module picked with two groups keeps both groups but one lecture', async () => {
  assert.equal(events(await (await get('m=AC324:A,AC324:B')).text()), 3);
});

test('unknown modules give an empty calendar, not an error, so a subscription keeps working', async () => {
  const res = await get('m=ZZ999');
  assert.equal(res.status, 200);
  assert.equal(events(await res.text()), 0);
});

test('missing timetable data is a 503, not a crash', async () => {
  const res = await get('m=AC324', {});
  assert.equal(res.status, 503);
});

test('bad selections are 400s', async () => {
  assert.equal((await get('')).status, 400);
  assert.equal((await get(`m=${Array.from({ length: 61 }, (_, i) => `M${i}`).join(',')}`)).status, 400);
});

test('a long course name is cut to keep the calendar name sane', async () => {
  const body = (await (await get(`m=AC324&c=${'A'.repeat(500)}`)).text()).replace(/\r\n /g, ''); // unfold long lines
  assert.match(body, new RegExp(`X-WR-CALNAME:${'A'.repeat(80)} timetable`));
});
