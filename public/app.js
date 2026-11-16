'use strict';

const MAX_MODULES = 60; // same limit as the Worker
const MAX_RESULTS = 40;
// Broad courses (e.g. Science, MH201) list every subject's modules; past this
// many, students pick their subjects first.
const SUBJECT_STEP_OVER = 30;

const $ = (id) => document.getElementById(id);

let index = null;
let course = null;
const ticked = new Set();
const groupOf = new Map(); // module -> chosen group, absent = all groups
const chosenSubjects = new Set();

const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ');
// The code's letters (as in src/lib.js), unless the module is on listed subjects like Pure Maths.
const subjectsOf = (m) => index.moduleSubjects[m] || [(m.match(/^[A-Za-z]+/) || [''])[0].toUpperCase()];
const moduleName = (m) => index.names[m] || index.names[m.split('_')[0]] || ''; // same as src/lib.js
const shownModules = () => course.m.filter((m) => subjectsOf(m).some((s) => chosenSubjects.has(s)));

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
  chosenSubjects.clear();
  for (const m of c.m) ticked.add(m);
  const askSubjects = c.m.length > SUBJECT_STEP_OVER;
  if (!askSubjects) for (const m of c.m) for (const s of subjectsOf(m)) chosenSubjects.add(s);
  $('courseName').textContent = c.n;
  $('courseCode').textContent = c.c;
  $('coursePicker').hidden = true;
  $('courseChosen').hidden = false;
  $('subjectsStep').hidden = !askSubjects;
  $('modulesStep').hidden = false;
  $('subscribeStep').hidden = false;
  $('moduleFilter').value = '';
  if (askSubjects) renderSubjects();
  renderModules();
  updateLinks();
}

function changeCourse() {
  $('coursePicker').hidden = false;
  $('courseChosen').hidden = true;
  $('subjectsStep').hidden = true;
  $('modulesStep').hidden = true;
  $('subscribeStep').hidden = true;
  $('courseSearch').focus();
}

// ---------- subjects (broad courses only) ----------

function renderSubjects() {
  const counts = new Map();
  for (const m of course.m) for (const s of subjectsOf(m)) counts.set(s, (counts.get(s) || 0) + 1);
  const name = (s) => index.subjects[s] || '';
  const list = $('subjectList');
  list.textContent = '';
  for (const s of [...counts.keys()].sort((a, b) => name(a).localeCompare(name(b)) || a.localeCompare(b))) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = '<span></span> <span class="muted"></span>';
    const code = s.split('-')[0]; // "MT-pure" -> "MT"
    btn.firstChild.textContent = name(s) ? `${code} · ${name(s)}` : code;
    btn.lastChild.textContent = counts.get(s);
    btn.addEventListener('click', () => {
      const on = !chosenSubjects.has(s);
      on ? chosenSubjects.add(s) : chosenSubjects.delete(s);
      btn.setAttribute('aria-pressed', String(on));
      renderModules();
      updateLinks();
    });
    list.append(btn);
  }
}

// ---------- step 2: modules ----------

function renderModules() {
  const list = $('moduleList');
  list.textContent = '';
  if (!chosenSubjects.size) list.innerHTML = '<li class="muted empty">Pick your subjects above to see their modules.</li>';
  for (const m of shownModules()) {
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
    const code = document.createElement('span');
    code.textContent = m;
    label.append(box, code);
    if (moduleName(m)) {
      const title = document.createElement('span');
      title.className = 'muted';
      title.textContent = moduleName(m);
      label.append(title);
    }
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
  for (const li of $('moduleList').children) if (li.dataset.module) li.hidden = !!q && !norm(`${li.dataset.module} ${moduleName(li.dataset.module)}`).includes(q);
}

function setAll(on) {
  // Only the modules the filter shows, so "MT" + "Tick all" ticks maths only.
  for (const li of $('moduleList').children) {
    if (li.hidden || !li.dataset.module) continue;
    const m = li.dataset.module;
    on ? ticked.add(m) : ticked.delete(m);
    li.querySelector('input').checked = on;
  }
  updateLinks();
}

// ---------- step 3: links ----------

const selectedModules = () => shownModules().filter((m) => ticked.has(m));

function feedUrl() {
  const m = selectedModules()
    .map((x) => encodeURIComponent(x) + (groupOf.has(x) ? `:${encodeURIComponent(groupOf.get(x))}` : ''))
    .join(',');
  return `${location.origin}/cal.ics?c=${encodeURIComponent(course.c)}&m=${m}`;
}

function updateLinks() {
  const n = selectedModules().length;
  const ok = n > 0 && n <= MAX_MODULES;
  $('selectionSummary').textContent =
    !chosenSubjects.size ? 'Pick your subjects first.' : n === 0 ? 'Tick at least one module.' : n > MAX_MODULES ? `${n} modules ticked. Untick the ones you don't take (at most ${MAX_MODULES}).` : `${n} module${n === 1 ? '' : 's'} in your calendar.`;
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
