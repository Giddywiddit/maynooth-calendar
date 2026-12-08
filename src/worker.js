// Serves the site from public/ and builds calendar feeds at /cal.ics.
//
//   /cal.ics?m=CS181:A,CS191&c=CSEA%201
//     m  modules to include, each optionally limited to one group
//     c  course code, only used to name the calendar

import { dedupe, inGroup, moduleName, parseSelection, slug, toIcs } from './lib.js';

const MAX_MODULES = 60;
const MAX_NAME = 80;

async function readJson(env, base, file) {
  const res = await env.ASSETS.fetch(new URL(`/data/${file}`, base));
  return res.ok ? res.json() : null;
}

async function calendar(url, env) {
  const selection = parseSelection(url.searchParams.get('m'));
  if (!selection.length) return new Response('Add ?m=MODULE,MODULE:GROUP to the link.', { status: 400 });
  if (selection.length > MAX_MODULES) return new Response(`At most ${MAX_MODULES} modules.`, { status: 400 });

  const index = await readJson(env, url, 'index.json');
  if (!index) return new Response('Timetable data is missing. Try again later.', { status: 503, headers: { 'Retry-After': '3600' } });
  const lists = await Promise.all(
    selection.map(async ({ module, group }) => {
      const title = moduleName(index.names, module);
      const events = (await readJson(env, url, `m/${slug(module)}.json`)) || [];
      return events.filter((ev) => inGroup(ev, group)).map((ev) => (title ? { ...ev, t: title } : ev));
    }),
  );
  const events = dedupe(lists.flat().sort((a, b) => a.s - b.s));

  const course = url.searchParams.get('c')?.slice(0, MAX_NAME);
  const body = toIcs(events, { name: course ? `${course} timetable` : 'Maynooth timetable', updated: index.updated });
  return new Response(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="timetable.ics"',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/cal.ics') return calendar(url, env);
    return env.ASSETS.fetch(request);
  },
};
