'use strict';
/* =====================================================================
   1. API DATA LAYER
   Browser preferences stay in localStorage; app data comes from Express.
   ===================================================================== */
const uid = () => Math.random().toString(36).slice(2, 10);
const dayOffset = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const blank = () => ({ id: uid(), title: '', description: '', completed: false, completedAt: null, dueDate: '', dueTime: '', priority: 'medium', projectId: '', tags: [], subtasks: [], reminder: false, createdAt: new Date().toISOString(), deletedAt: null });

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  if (response.status === 204) return null;
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'The server request failed.');
  return body;
}

const Api = {
  load: () => apiRequest('/api/bootstrap'),
  authenticate: (mode, email, password) => apiRequest(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify({ email, password }) }),
  signout: () => apiRequest('/api/auth/signout', { method: 'POST' }),
  saveTask: task => {
    const exists = state.tasks.some(saved => saved.id === task.id);
    return apiRequest(exists ? `/api/tasks/${encodeURIComponent(task.id)}` : '/api/tasks', {
      method: exists ? 'PUT' : 'POST', body: JSON.stringify(task),
    });
  },
  deleteTask: id => apiRequest(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  saveProfile: profile => apiRequest('/api/profile', { method: 'PUT', body: JSON.stringify(profile) }),
  reset: () => apiRequest('/api/reset', { method: 'POST' }),
};

/* =====================================================================
   2. STATE AND SELECTORS (pure functions, no DOM)
   ===================================================================== */
const state = { tasks: [], projects: [], user: null, isAuthenticated: false, nav: 'inbox', q: '', f: { status: '', priority: '', project: '', tag: '', due: '' }, sort: 'due', view: localStorage.getItem('taskflow.view') || 'list', loading: true };
const today = () => dayOffset(0);
const live = t => !t.deletedAt;
const open = t => live(t) && !t.completed;
const isOverdue = t => open(t) && !!t.dueDate && t.dueDate < today();
const NAV = [['inbox', 'Inbox', 'inbox', open], ['today', 'Today', 'today', t => open(t) && !!t.dueDate && t.dueDate <= today()], ['upcoming', 'Upcoming', 'upcoming', t => open(t) && t.dueDate > today()], ['completed', 'Completed', 'completed', t => live(t) && t.completed], ['trash', 'Trash', 'trash', t => !!t.deletedAt]];
const inNav = (t, nav) => nav.startsWith('p:') ? live(t) && t.projectId === nav.slice(2) : NAV.find(n => n[0] === nav)[3](t);
const projectOf = id => state.projects.find(p => p.id === id);
const navTitle = () => state.nav.startsWith('p:') ? projectOf(state.nav.slice(2))?.name ?? 'Project' : NAV.find(n => n[0] === state.nav)[1];
const filtersActive = () => !!state.q.trim() || Object.values(state.f).some(Boolean);

function visible() {
  const q = state.q.trim().toLowerCase(), f = state.f, t0 = today(), wk = dayOffset(7), P = { high: 0, medium: 1, low: 2 };
  const due = t => (t.dueDate || '9999');
  const by = {
    due: (a, b) => due(a).localeCompare(due(b)) || (a.dueTime || '').localeCompare(b.dueTime || '') || P[a.priority] - P[b.priority],
    priority: (a, b) => P[a.priority] - P[b.priority] || due(a).localeCompare(due(b)),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
  };
  return state.tasks.filter(t => inNav(t, state.nav)
    && (!q || t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
    && (!f.status || (f.status === 'completed') === t.completed)
    && (!f.priority || t.priority === f.priority) && (!f.project || t.projectId === f.project) && (!f.tag || t.tags.includes(f.tag))
    && (!f.due || (f.due === 'none' ? !t.dueDate : f.due === 'overdue' ? isOverdue(t) : f.due === 'today' ? t.dueDate === t0 : !!t.dueDate && t.dueDate >= t0 && t.dueDate <= wk)))
    .sort((a, b) => (a.completed - b.completed) || by[state.sort](a, b));
}

/* =====================================================================
   3. RENDERING (state in, HTML out)
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = s => s[0].toUpperCase() + s.slice(1);
const IC = { inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5.1L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.5-6.9A2 2 0 0016.8 4H7.2a2 2 0 00-1.7 1.1z', today: 'M3 4h18v18H3zM16 2v4M8 2v4M3 10h18', upcoming: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2', completed: 'M22 11.1V12a10 10 0 11-5.9-9.1M22 4L12 14l-3-3', trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14', edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z', bell: 'M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0', menu: 'M3 12h18M3 6h18M3 18h18', search: 'M21 21l-4.3-4.3M11 18a7 7 0 100-14 7 7 0 000 14z', sun: 'M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4', moon: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z', restore: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5', x: 'M18 6L6 18M6 6l12 12' };
const svg = (n, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[n]}"/></svg>`;
const fmt = d => d === today() ? 'Today' : d === dayOffset(1) ? 'Tomorrow' : d === dayOffset(-1) ? 'Yesterday' : new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const initials = n => (n || '').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '?';

function renderNav() {
  const item = (id, inner, n) => `<button class="nav-item" data-nav="${id}" aria-current="${state.nav === id}">${inner}<b>${n}</b></button>`;
  $('#nav').innerHTML = NAV.map(([id, label, icon]) => item(id, `${svg(icon, 18)}<span>${label}</span>`, state.tasks.filter(t => inNav(t, id)).length)).join('');
  $('#projects').innerHTML = state.projects.map(p => item('p:' + p.id, `<i class="dot" style="background:${p.color}"></i><span>${esc(p.name)}</span>`, state.tasks.filter(t => open(t) && t.projectId === p.id).length)).join('');
}

function renderStats() {
  const all = state.tasks.filter(live), t0 = today(), weekAgo = Date.now() - 7 * 864e5;
  const done = all.filter(t => t.completed).length, pct = all.length ? Math.round(done / all.length * 100) : 0;
  const card = (label, v, cls = '') => `<div class="card ${cls}"><small>${label}</small><strong>${v}</strong></div>`;
  $('#stats').innerHTML = card('Due today', all.filter(t => !t.completed && t.dueDate === t0).length)
    + card('Overdue', all.filter(isOverdue).length, all.some(isOverdue) ? 'bad' : '')
    + card('Completed this week', all.filter(t => t.completed && t.completedAt && Date.parse(t.completedAt) > weekAgo).length)
    + `<div class="card prog" role="img" aria-label="${pct} percent of tasks completed"><div class="ring" style="--p:${pct}"></div><div><small>Overall progress</small><strong>${pct}%</strong></div></div>`;
}

function renderFilters() {
  const tags = [...new Set(state.tasks.filter(live).flatMap(t => t.tags))].sort();
  $('#fProject').innerHTML = '<option value="">All projects</option>' + state.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  $('#fTag').innerHTML = '<option value="">All tags</option>' + tags.map(g => `<option value="${esc(g)}">#${esc(g)}</option>`).join('');
  $$('[data-f]').forEach(s => s.value = s.dataset.f === 'sort' ? state.sort : state.f[s.dataset.f]);
  $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === state.view));
}

function rowHTML(t) {
  const p = projectOf(t.projectId), n = t.subtasks.length, d = t.subtasks.filter(s => s.done).length, list = state.view === 'list', od = isOverdue(t);
  const chips = [
    t.dueDate && `<span class="chip ${od ? 'bad' : ''}">${svg('today', 13)}${esc(fmt(t.dueDate))}${t.dueTime ? ' at ' + t.dueTime : ''}${od ? ', overdue' : ''}</span>`,
    `<span class="chip pri-${t.priority}">${cap(t.priority)} priority</span>`,
    p && `<span class="chip"><i class="dot" style="background:${p.color};margin:0"></i>${esc(p.name)}</span>`,
    ...t.tags.map(g => `<span class="chip tag">#${esc(g)}</span>`),
    n && `<span class="chip" title="${d} of ${n} subtasks done"><span class="mini"><i style="width:${d / n * 100}%"></i></span>${d}/${n}</span>`,
    t.reminder && `<span class="chip" title="Reminder marked. Notifications are not implemented yet.">${svg('bell', 13)}Reminder</span>`,
  ].filter(Boolean).join('');
  const subs = list && n ? `<ul class="subs">${t.subtasks.map(s => `<li><label><input type="checkbox" data-sub="${s.id}" ${s.done ? 'checked' : ''} ${t.deletedAt || !state.isAuthenticated ? 'disabled' : ''}><span class="${s.done ? 'strike' : ''}">${esc(s.title)}</span></label></li>`).join('')}</ul>` : '';
  const acts = !state.isAuthenticated
    ? `<button class="signin-hint" type="button" data-open-auth data-auth-mode="signin">Sign in to manage</button>`
    : t.deletedAt
      ? `<button data-act="restore" aria-label="Restore ${esc(t.title)}">${svg('restore')}Restore</button><button data-act="purge" aria-label="Delete ${esc(t.title)} permanently">${svg('trash')}Delete forever</button>`
      : `<button data-act="edit" aria-label="Edit ${esc(t.title)}">${svg('edit')}</button><button data-act="delete" aria-label="Move ${esc(t.title)} to Trash">${svg('trash')}</button>`;
  return `<li class="task ${t.completed ? 'done' : ''} ${od ? 'overdue' : ''}" data-id="${t.id}">
    <input type="checkbox" class="chk" aria-label="Mark ${esc(t.title)} as complete" ${t.completed ? 'checked' : ''} ${t.deletedAt || !state.isAuthenticated ? 'disabled' : ''}>
    <div><div class="title">${esc(t.title)}</div>${list && t.description ? `<p class="desc">${esc(t.description)}</p>` : ''}<div class="meta">${chips}</div>${subs}</div>
    <div class="actions">${acts}</div></li>`;
}

const EMPTY = { inbox: ['Your inbox is clear', 'Nothing is waiting for you. Add a task to get started.'], today: ['Nothing due today', 'Enjoy the calm, or plan something for later.'], upcoming: ['No upcoming tasks', 'Tasks with a future due date will show up here.'], completed: ['No completed tasks yet', 'Finished tasks will collect here.'], trash: ['Trash is empty', 'Deleted tasks stay here until you delete them forever.'] };

function renderList() {
  const ul = $('#list'), items = visible();
  ul.dataset.view = state.view; ul.className = 'list ' + (state.view === 'compact' ? 'compact' : ''); ul.setAttribute('aria-busy', state.loading);
  $('#pageTitle').textContent = navTitle();
  $('#pageCount').textContent = state.loading ? '' : `${items.length} ${items.length === 1 ? 'task' : 'tasks'}`;
  if (state.loading) { ul.innerHTML = '<li class="skel"></li>'.repeat(4); return; }
  if (items.length) { ul.innerHTML = items.map(rowHTML).join(''); return; }
  let h, p, btn;
  if (filtersActive()) [h, p, btn] = ['No matching tasks', 'Try a different search or clear the filters.', '<button class="btn" data-clear>Clear search and filters</button>'];
  else if (!state.isAuthenticated && state.nav === 'inbox') [h, p, btn] = ['Your task list starts here', 'Sign in or create an account to save tasks that only you can see.', '<button class="btn primary" data-open-auth>Get started</button>'];
  else if (!state.tasks.some(live) && state.nav === 'inbox') [h, p, btn] = ['Welcome to TaskFlow', 'Capture your first task and it will appear here.', '<button class="btn primary" data-open-task>Add your first task</button>'];
  else [h, p] = EMPTY[state.nav] ?? ['No tasks in this project', 'Add a task and assign it to this project.'];
  ul.innerHTML = `<li class="empty"><h2>${h}</h2><p>${p}</p>${btn ?? ''}</li>`;
}

function renderProfile() {
  const user = state.user;
  const name = user?.name || 'Guest';
  Object.assign($('#avatar'), { textContent: initials(name) }).style.background = user?.color || '#7B82A8';
  $('#pName').textContent = name;
  $('#pRole').textContent = user?.email || 'Preview mode';
  $('#authBtn').textContent = state.isAuthenticated ? 'Sign out' : 'Sign in';
  $('#authBtn').classList.toggle('primary', !state.isAuthenticated);
  $('#previewBanner').hidden = state.isAuthenticated;
  $('#resetMenu').hidden = !state.isAuthenticated;
  $('#signOutMenu').hidden = !state.isAuthenticated;
}
const render = () => { renderNav(); renderStats(); renderFilters(); renderList(); renderProfile(); };

/* =====================================================================
   4. UI ACTIONS AND EVENTS
   ===================================================================== */
function toast(msg, action) {
  const el = document.createElement('div'); el.className = 'toast'; el.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { action.fn(); el.remove(); }; el.append(b); }
  $('#toasts').append(el); setTimeout(() => el.remove(), 5000);
}
function confirmBox(msg, okLabel = 'Delete') {
  const d = $('#confirmDialog'); $('#confirmMsg').textContent = msg; $('#confirmOk').textContent = okLabel; d.returnValue = ''; d.showModal();
  return new Promise(res => d.addEventListener('close', () => res(d.returnValue === 'ok'), { once: true }));
}
async function patch(id, fn, focusSel) {
  if (!requireSignIn()) return;
  const t = state.tasks.find(x => x.id === id); fn(t); await Api.saveTask(t); render();
  if (focusSel) $(`[data-id="${id}"] ${focusSel}`)?.focus();
}
function setTheme(t) {
  document.documentElement.dataset.theme = t; localStorage.setItem('taskflow.theme', t);
  const b = $('#themeBtn'); b.innerHTML = svg(t === 'dark' ? 'sun' : 'moon', 18); b.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
}
const fail = (id, msg) => { $('#' + id).setAttribute('aria-invalid', 'true'); $('#e-' + id).textContent = msg; return false; };
const clearErrors = f => { $$('[aria-invalid]', f).forEach(i => i.removeAttribute('aria-invalid')); $$('.err', f).forEach(e => e.textContent = ''); };

/* ---- Task dialog ---- */
const taskDlg = $('#taskDialog'), taskForm = $('#taskForm'); let editingId = null, draftSubs = [];
function renderSubs() {
  $('#subList').innerHTML = draftSubs.map((s, i) => `<li><input type="checkbox" data-i="${i}" ${s.done ? 'checked' : ''} aria-label="Done"><span>${esc(s.title)}</span><button type="button" data-rm="${i}" aria-label="Remove subtask ${esc(s.title)}">${svg('x', 14)}</button></li>`).join('');
}
function openTask(id) {
  if (!requireSignIn()) return;
  const t = id ? state.tasks.find(x => x.id === id) : null; editingId = id || null; clearErrors(taskForm);
  $('#taskDialogTitle').textContent = t ? 'Edit task' : 'New task';
  $('#tProject').innerHTML = '<option value="">No project</option>' + state.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  const v = t || { ...blank(), projectId: state.nav.startsWith('p:') ? state.nav.slice(2) : '', dueDate: state.nav === 'today' ? today() : '' };
  $('#tTitle').value = v.title; $('#tDesc').value = v.description; $('#tDate').value = v.dueDate; $('#tTime').value = v.dueTime;
  $('#tProject').value = v.projectId; $('#tTags').value = v.tags.join(', '); $('#tReminder').checked = v.reminder;
  taskForm.elements.priority.value = v.priority; draftSubs = v.subtasks.map(s => ({ ...s })); renderSubs(); taskDlg.showModal(); $('#tTitle').focus();
}
function addSub() { const i = $('#subNew'), title = i.value.trim(); if (!title) return; draftSubs.push({ id: uid(), title, done: false }); i.value = ''; renderSubs(); i.focus(); }
taskForm.addEventListener('submit', async e => {
  e.preventDefault(); clearErrors(taskForm);
  if (!requireSignIn()) return;
  const title = $('#tTitle').value.trim(), date = $('#tDate').value, time = $('#tTime').value; let ok = true;
  if (!title) ok = fail('tTitle', 'Enter a task title.'); else if (title.length > 120) ok = fail('tTitle', 'Keep the title under 120 characters.');
  if (time && !date) ok = fail('tTime', 'Choose a due date to use a due time.');
  if (!ok) return;
  const old = editingId && state.tasks.find(x => x.id === editingId);
  const task = { ...(old || blank()), title, description: $('#tDesc').value.trim(), dueDate: date, dueTime: time, priority: taskForm.elements.priority.value, projectId: $('#tProject').value,
    tags: [...new Set($('#tTags').value.split(',').map(s => s.trim().replace(/^#/, '').toLowerCase()).filter(Boolean))].slice(0, 8), subtasks: draftSubs, reminder: $('#tReminder').checked };
  $('#taskSave').disabled = true;
  try { await Api.saveTask(task); if (!old) state.tasks.push(task); else Object.assign(old, task); taskDlg.close(); render(); toast(old ? 'Task updated' : 'Task created'); }
  catch { toast('Could not save the task. Try again.'); } finally { $('#taskSave').disabled = false; }
});
$('#subAdd').onclick = addSub;
$('#subNew').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addSub(); } });
$('#subList').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { draftSubs.splice(+b.dataset.rm, 1); renderSubs(); } });
$('#subList').addEventListener('change', e => { if (e.target.dataset.i) draftSubs[+e.target.dataset.i].done = e.target.checked; });

/* ---- Sign in, sign up, and profile ---- */
const authDlg = $('#authDialog'), authForm = $('#authForm');
const profDlg = $('#profileDialog'), profForm = $('#profileForm');
let authMode = 'signin';

function openAuth(mode = 'signin') {
  setAuthMode(mode);
  clearErrors(authForm);
  $('#authMessage').textContent = '';
  if (!authDlg.open) authDlg.showModal();
  $('#authEmail').focus();
}
function setAuthMode(mode) {
  authMode = mode;
  const signingUp = mode === 'signup';
  $('#authTitle').textContent = signingUp ? 'Create your account' : 'Welcome back';
  $('#authIntro').textContent = signingUp ? 'Create an account to keep your tasks private.' : 'Sign in to manage your private tasks.';
  $('#authSubmit').textContent = signingUp ? 'Create account' : 'Sign in';
  $('#confirmPasswordRow').hidden = !signingUp;
  $('#authPassword').autocomplete = signingUp ? 'new-password' : 'current-password';
  $('#signInTab').classList.toggle('active', !signingUp);
  $('#signUpTab').classList.toggle('active', signingUp);
  $('#signInTab').setAttribute('aria-selected', String(!signingUp));
  $('#signUpTab').setAttribute('aria-selected', String(signingUp));
  $('#authMessage').textContent = '';
}
function requireSignIn() {
  if (state.isAuthenticated) return true;
  openAuth('signin');
  return false;
}
function setMenu(openIt) { $('#menu').hidden = !openIt; $('#profileBtn').setAttribute('aria-expanded', String(openIt)); }

$('#signInTab').onclick = () => setAuthMode('signin');
$('#signUpTab').onclick = () => setAuthMode('signup');
$('#profileBtn').onclick = e => {
  e.stopPropagation();
  if (!state.isAuthenticated) return openAuth('signin');
  setMenu($('#menu').hidden);
};
document.addEventListener('click', e => { if (!e.target.closest('.profile')) setMenu(false); });
$('#menu').addEventListener('click', async e => {
  const action = e.target.closest('[data-menu]')?.dataset.menu;
  if (!action) return;
  setMenu(false);
  if (action === 'profile') {
    clearErrors(profForm);
    $('#fName').value = state.user?.name || '';
    $('#fColor').value = state.user?.color || '#4F46E5';
    profDlg.showModal();
    $('#fName').focus();
  }
  if (action === 'signout') await signOut();
  if (action === 'reset' && await confirmBox('Delete all tasks in your account? This cannot be undone.', 'Reset my tasks')) {
    await Api.reset(); await boot(); toast('Your tasks were reset');
  }
});

async function signOut() {
  try {
    await Api.signout();
    state.nav = 'inbox';
    await boot();
    toast('Signed out. You are viewing the public preview.');
  } catch (error) { toast(error.message || 'Could not sign out.'); }
}

authForm.addEventListener('submit', async e => {
  e.preventDefault();
  clearErrors(authForm);
  $('#authMessage').textContent = '';
  const email = $('#authEmail').value.trim();
  const password = $('#authPassword').value;
  const confirm = $('#authConfirm').value;
  let valid = true;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) valid = fail('authEmail', 'Enter a valid email address.');
  if (!password || password.length > 128) valid = fail('authPassword', 'Enter your password.');
  if (authMode === 'signup' && password.length < 12) valid = fail('authPassword', 'Use at least 12 characters.');
  if (authMode === 'signup' && password !== confirm) valid = fail('authConfirm', 'The passwords do not match.');
  if (!valid) return;

  $('#authSubmit').disabled = true;
  try {
    await Api.authenticate(authMode, email, password);
    authDlg.close();
    authForm.reset();
    state.nav = 'inbox';
    await boot();
    toast(authMode === 'signup' ? 'Account created' : 'Signed in');
  } catch (error) {
    $('#authMessage').textContent = error.message || 'Could not sign in. Try again.';
  } finally { $('#authSubmit').disabled = false; }
});

profForm.addEventListener('submit', async e => {
  e.preventDefault(); clearErrors(profForm);
  const name = $('#fName').value.trim();
  if (!name) return fail('fName', 'Enter your name.');
  try {
    state.user = await Api.saveProfile({ name, color: $('#fColor').value });
    profDlg.close(); render(); toast('Profile saved to your account');
  } catch (error) { toast(error.message || 'Could not save your profile.'); }
});

/* ---- Lists, filters, navigation ---- */
$('#list').addEventListener('change', e => {
  const id = e.target.closest('.task')?.dataset.id; if (!id) return;
  if (e.target.matches('.chk')) { const on = e.target.checked; patch(id, t => { t.completed = on; t.completedAt = on ? new Date().toISOString() : null; }, '.chk'); if (on) toast('Task completed'); }
  else if (e.target.dataset.sub) { const sid = e.target.dataset.sub; patch(id, t => { t.subtasks.find(s => s.id === sid).done = e.target.checked; }, `[data-sub="${sid}"]`); }
});
$('#list').addEventListener('click', async e => {
  if (e.target.closest('[data-clear]')) { state.q = ''; $('#search').value = ''; Object.keys(state.f).forEach(k => state.f[k] = ''); return render(); }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const id = b.closest('.task').dataset.id, t = state.tasks.find(x => x.id === id);
  if (b.dataset.act === 'edit') openTask(id);
  if (b.dataset.act === 'delete') { await patch(id, x => { x.deletedAt = new Date().toISOString(); }); toast('Task moved to Trash', { label: 'Undo', fn: () => patch(id, x => { x.deletedAt = null; }) }); }
  if (b.dataset.act === 'restore') { await patch(id, x => { x.deletedAt = null; }); toast('Task restored'); }
  if (b.dataset.act === 'purge' && await confirmBox(`Delete “${t.title}” forever? This cannot be undone.`)) { await Api.deleteTask(id); state.tasks = state.tasks.filter(x => x.id !== id); render(); toast('Task deleted permanently'); }
});
$('.sidebar').addEventListener('click', e => { const n = e.target.closest('[data-nav]'); if (n) { state.nav = n.dataset.nav; document.body.classList.remove('nav-open'); render(); } });
$('#search').addEventListener('input', e => { state.q = e.target.value; renderList(); });
$$('[data-f]').forEach(s => s.addEventListener('change', () => { s.dataset.f === 'sort' ? state.sort = s.value : state.f[s.dataset.f] = s.value; renderList(); }));
$$('[data-view]').forEach(b => b.onclick = () => { state.view = b.dataset.view; localStorage.setItem('taskflow.view', state.view); render(); });
$('#quick').addEventListener('submit', async e => {
  e.preventDefault(); if (!requireSignIn()) return; const inp = $('#quickInput'), title = inp.value.trim();
  if (!title) { inp.focus(); return toast('Type a task title first'); }
  const t = { ...blank(), title, dueDate: state.nav === 'today' ? today() : '', projectId: state.nav.startsWith('p:') ? state.nav.slice(2) : '' };
  await Api.saveTask(t); state.tasks.push(t); inp.value = ''; render(); toast('Task added'); inp.focus();
});
document.addEventListener('click', e => {
  if (e.target.closest('[data-open-task]')) { document.body.classList.remove('nav-open'); openTask(); }
  const authButton = e.target.closest('[data-open-auth]');
  if (authButton) openAuth(authButton.dataset.authMode || 'signup');
  if (e.target.closest('[data-close]')) e.target.closest('dialog').close();
});
$('#menuBtn').onclick = () => document.body.classList.add('nav-open');
$('#scrim').onclick = () => document.body.classList.remove('nav-open');
$('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('#authBtn').onclick = () => state.isAuthenticated ? signOut() : openAuth('signin');
document.addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (e.key === 'n') { e.preventDefault(); openTask(); } else if (e.key === '/') { e.preventDefault(); $('#search').focus(); }
});

async function boot() {
  state.loading = true; render();
  try { Object.assign(state, await Api.load(), { loading: false }); } catch { state.loading = false; toast('Could not load TaskFlow. Check the server and database.'); }
  render();
}
$('#menuBtn').innerHTML = svg('menu', 18); $('#searchIcon').innerHTML = svg('search', 16);
$$('[data-close].icon-btn').forEach(b => b.innerHTML = svg('x', 18));
setTheme(document.documentElement.dataset.theme);
boot();
