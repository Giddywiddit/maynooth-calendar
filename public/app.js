'use strict';

const MAX_MODULES = 60; // same limit as the Worker
const MAX_RESULTS = 40;

const $ = (id) => document.getElementById(id);

let index = null;
let course = null;
const ticked = new Set();
const groupOf = new Map(); // module -> chosen group, absent = all groups

const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ');

// ---------- step 1: course ----------

function renderCourseResults() {
  const q = norm($('courseSearch').value.trim());
  const list = $('courseResults');
  list.textContent = '';
  if (!q) return;
  const matches = index.courses.filter((c) => norm(`${c.n} ${c.c}`).includes(q));
  for (const c of matches.slice(0, MAX_RESULTS)) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.innerHTML = '<span></span><span class="muted"></span>';
    btn.firstChild.textContent = c.n;
    btn.lastChild.textContent = `${c.c} · ${c.m.length} modules`;
    btn.addEventListener('click', () => chooseCourse(c));
    li.append(btn);
    list.append(li);
  }
  if (!matches.length) list.innerHTML = '<li class="muted empty">No course matches that.</li>';
  else if (matches.length > MAX_RESULTS) list.insertAdjacentHTML('beforeend', `<li class="muted empty">${matches.length - MAX_RESULTS} more, keep typing to narrow it down.</li>`);
}

function chooseCourse(c) {
  course = c;
  ticked.clear();
  groupOf.clear();
  for (const m of c.m) ticked.add(m);
  $('courseName').textContent = c.n;
  $('courseCode').textContent = c.c;
  $('coursePicker').hidden = true;
  $('courseChosen').hidden = false;
  $('modulesStep').hidden = false;
  $('subscribeStep').hidden = false;
  $('moduleFilter').value = '';
  renderModules();
  updateLinks();
}

function changeCourse() {
  $('coursePicker').hidden = false;
  $('courseChosen').hidden = true;
  $('modulesStep').hidden = true;
  $('subscribeStep').hidden = true;
  $('courseSearch').focus();
}

// ---------- step 2: modules ----------

function renderModules() {
  const list = $('moduleList');
  list.textContent = '';
  for (const m of course.m) {
    const li = document.createElement('li');
    li.dataset.module = m;

    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = ticked.has(m);
    box.addEventListener('change', () => {
      box.checked ? ticked.add(m) : ticked.delete(m);
      updateLinks();
    });
    label.append(box, ` ${m}`);
    li.append(label);

    const groups = index.groups[m];
    if (groups) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', `${m} group`);
      select.add(new Option('All groups', ''));
      for (const g of groups) select.add(new Option(`Group ${g}`, g));
      select.value = groupOf.get(m) || '';
      select.addEventListener('change', () => {
        select.value ? groupOf.set(m, select.value) : groupOf.delete(m);
        updateLinks();
      });
      li.append(select);
    }
    list.append(li);
  }
  filterModules();
}

function filterModules() {
  const q = norm($('moduleFilter').value.trim());
  for (const li of $('moduleList').children) li.hidden = !!q && !norm(li.dataset.module).includes(q);
}

function setAll(on) {
  // Only the modules the filter shows, so "MT" + "Tick all" ticks maths only.
  for (const li of $('moduleList').children) {
    if (li.hidden) continue;
    const m = li.dataset.module;
    on ? ticked.add(m) : ticked.delete(m);
    li.querySelector('input').checked = on;
  }
  updateLinks();
}

// ---------- step 3: links ----------

function feedUrl() {
  const m = course.m
    .filter((x) => ticked.has(x))
    .map((x) => encodeURIComponent(x) + (groupOf.has(x) ? `:${encodeURIComponent(groupOf.get(x))}` : ''))
    .join(',');
  return `${location.origin}/cal.ics?c=${encodeURIComponent(course.c)}&m=${m}`;
}

function updateLinks() {
  const n = ticked.size;
  const ok = n > 0 && n <= MAX_MODULES;
  $('selectionSummary').textContent =
    n === 0 ? 'Tick at least one module.' : n > MAX_MODULES ? `${n} modules ticked. Untick the ones you don't take (at most ${MAX_MODULES}).` : `${n} module${n === 1 ? '' : 's'} in your calendar.`;
  $('selectionSummary').classList.toggle('error', !ok);
  $('subscribeStep').classList.toggle('disabled', !ok);

  const https = ok ? feedUrl() : '';
  const webcal = https.replace(/^https?:/, 'webcal:');
  const name = `${course.c} timetable`;
  $('feedUrl').value = https;
  $('googleLink').href = ok ? `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}` : '#';
  $('appleLink').href = ok ? webcal : '#';
  $('outlookLink').href = ok ? `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=${encodeURIComponent(name)}` : '#';
  $('copyLink').disabled = !ok;
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText($('feedUrl').value);
    $('copyLink').textContent = 'Copied';
  } catch {
    $('feedUrl').select();
    $('copyLink').textContent = 'Press ⌘C / Ctrl+C';
  }
  setTimeout(() => ($('copyLink').textContent = 'Copy link'), 2000);
}

// ---------- start ----------

$('courseSearch').addEventListener('input', renderCourseResults);
$('changeCourse').addEventListener('click', changeCourse);
$('moduleFilter').addEventListener('input', filterModules);
$('tickAll').addEventListener('click', () => setAll(true));
$('untickAll').addEventListener('click', () => setAll(false));
$('copyLink').addEventListener('click', copyLink);
$('feedUrl').addEventListener('focus', (e) => e.target.select());

fetch('/data/index.json')
  .then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.json();
  })
  .then((data) => {
    index = data;
    const updated = new Date(data.updated).toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric' });
    $('updated').textContent = `, last fetched ${updated}`;
    $('courseSearch').disabled = false;
    $('courseSearch').focus();
  })
  .catch(() => ($('loadError').hidden = false));
