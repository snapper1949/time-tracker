(function () {
  const $ = (id) => document.getElementById(id);
  const WEEK_STARTS_MONDAY = true;

  let currentId = null;
  let weekOffset = 0; // 0 = this week, -1 = last week...
  let editingSessionId = null;
  let editingProjectId = null;

  // ---------- time helpers ----------
  const pad = (n) => String(n).padStart(2, '0');
  const durMs = (s) => (s.end ? new Date(s.end) : new Date()) - new Date(s.start);
  const hm = (ms) => {
    const m = Math.round(ms / 60000);
    return `${Math.floor(m / 60)}:${pad(m % 60)}`;
  };
  const hms = (ms) => {
    const t = Math.floor(ms / 1000);
    return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
  };
  const hoursDec = (ms) => (ms / 3600000).toFixed(2);
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const timeStr = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayLabel = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  };
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  function startOfWeek(d) {
    const s = startOfDay(d);
    const dow = s.getDay();
    const back = WEEK_STARTS_MONDAY ? (dow + 6) % 7 : dow;
    s.setDate(s.getDate() - back);
    return s;
  }
  const sumIn = (sessions, from, to) =>
    sessions.filter((s) => { const t = new Date(s.start); return t >= from && t < to; })
      .reduce((a, s) => a + durMs(s), 0);

  // ---------- rendering ----------
  const NO_GROUP = 'No folder';
  let collapsed = new Set(JSON.parse(localStorage.getItem('timetracker.collapsed') || '[]'));
  const saveCollapsed = () => localStorage.setItem('timetracker.collapsed', JSON.stringify([...collapsed]));

  function projectRow(p, running) {
    const li = document.createElement('li');
    li.className = 'project-item' + (p.id === currentId ? ' active' : '');
    li.dataset.id = p.id;
    const total = Store.sessions(p.id).reduce((a, s) => a + durMs(s), 0);
    li.innerHTML = `<span class="name"></span>${running && running.projectId === p.id ? '<span class="dot" title="Timer running"></span>' : ''}<span class="sum">${hm(total)}</span>`;
    li.querySelector('.name').textContent = p.name;
    li.onclick = () => { if (!window.__justDragged) select(p.id); };
    return li;
  }

  let lastListKey = '';
  function renderProjects() {
    const list = $('projectList');
    const running = Store.running();
    const all = Store.projects();
    const q = $('projectSearch').value.trim().toLowerCase();
    // Skip rebuilding when nothing visible changed, so a click that's in
    // progress (or a running timer's once-a-second refresh) isn't disrupted.
    const key = JSON.stringify([
      q, currentId, running && running.projectId, [...collapsed],
      Store.folders().map((f) => f.name),
      all.map((p) => [p.id, p.name, p.client, p.group, hm(Store.sessions(p.id).reduce((a, s) => a + durMs(s), 0))]),
    ]);
    if (key === lastListKey && list.childElementCount) return;
    lastListKey = key;
    const projects = q
      ? all.filter((p) => [p.name, p.client, p.group].some((v) => (v || '').toLowerCase().includes(q)))
      : all;
    list.innerHTML = '';
    $('noProjects').hidden = all.length > 0;
    $('noMatches').hidden = !(all.length && !projects.length);

    const groups = new Map();
    const folderNames = Store.folders().map((f) => f.name);
    // Empty folders are listed too, except while searching.
    if (!q) folderNames.forEach((n) => groups.set(n, []));
    projects.forEach((p) => {
      const g = (p.group || '').trim() || NO_GROUP;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(p);
    });
    const anyGroups = folderNames.length || all.some((p) => (p.group || '').trim());
    if (!anyGroups) { projects.forEach((p) => list.appendChild(projectRow(p, running))); return; }

    const names = [...groups.keys()].sort((a, b) => (a === NO_GROUP) - (b === NO_GROUP) || a.localeCompare(b));
    names.forEach((g) => {
      const items = groups.get(g);
      const isOpen = q ? true : !collapsed.has(g); // searching opens every group
      const li = document.createElement('li');
      li.className = 'group' + (isOpen ? ' open' : '');
      li.dataset.group = g === NO_GROUP ? '' : g;
      const total = items.reduce((a, p) => a + Store.sessions(p.id).reduce((x, s) => x + durMs(s), 0), 0);
      const live = running && items.some((p) => p.id === running.projectId);
      li.innerHTML = `<button class="group-head" aria-expanded="${isOpen}"><span class="chev">›</span><span class="gname"></span><span class="count">${items.length}</span>${live && !isOpen ? '<span class="dot"></span>' : ''}<span class="sum">${hm(total)}</span></button><ul class="group-list"></ul>`;
      li.querySelector('.gname').textContent = g;
      if (g !== NO_GROUP) {
        const more = document.createElement('button');
        more.className = 'folder-more';
        more.setAttribute('aria-label', `Edit folder ${g}`);
        more.textContent = '⋯';
        more.onclick = (e) => { e.stopPropagation(); openFolder(g); };
        li.querySelector('.group-head').after(more);
      }
      li.querySelector('.group-head').onclick = () => {
        if (q || window.__justDragged) return;
        collapsed.has(g) ? collapsed.delete(g) : collapsed.add(g);
        saveCollapsed();
        renderProjects();
      };
      const ul = li.querySelector('.group-list');
      items.forEach((p) => ul.appendChild(projectRow(p, running)));
      if (!items.length) ul.innerHTML = '<li class="folder-empty">Empty. Drag projects here.</li>';
      list.appendChild(li);
    });
  }
  $('projectSearch').addEventListener('input', renderProjects);
  $('projectSearch').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.target.value = ''; renderProjects(); }
    if (e.key === 'Enter') { const first = $('projectList').querySelector('.project-item'); if (first) first.click(); }
  });

  function renderProject() {
    const p = currentId && Store.project(currentId);
    document.body.classList.toggle('show-project', !!p);
    $('placeholder').hidden = !!p;
    $('projectView').hidden = !p;
    if (!p) return;

    $('projectName').textContent = p.name;
    $('projectClient').textContent = [p.client, p.rate ? `$${Number(p.rate).toFixed(2)}/hr` : '', p.taxable ? 'Taxable' : ''].filter(Boolean).join(' · ');

    const sessions = Store.sessions(p.id);
    const today = startOfDay(new Date());
    const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
    const wk = startOfWeek(new Date());
    const wkEnd = new Date(wk); wkEnd.setDate(wk.getDate() + 7);
    $('totalToday').textContent = hm(sumIn(sessions, today, tomorrow));
    $('totalWeek').textContent = hm(sumIn(sessions, wk, wkEnd));
    $('totalAll').textContent = hm(sessions.reduce((a, s) => a + durMs(s), 0));

    renderTimer();
    renderNotes(p);
    renderSessions(sessions);
    renderWeek(sessions);
  }

  function renderTimer() {
    const r = Store.running();
    const mine = r && r.projectId === currentId;
    const btn = $('timerBtn');
    btn.textContent = mine ? 'Stop' : 'Start';
    btn.classList.toggle('running', !!mine);
    document.querySelector('.timer-card').classList.toggle('live', !!mine);
    $('timerDisplay').textContent = mine ? hms(durMs(r)) : '00:00:00';
    if (mine) $('timerSince').textContent = `Started at ${timeStr(r.start)}`;
    else if (r) $('timerSince').textContent = `Timer running on ${Store.project(r.projectId)?.name || 'another project'}. Start here to switch.`;
    else $('timerSince').textContent = 'Not running';
  }

  function renderSessions(sessions) {
    const wrap = $('sessionGroups');
    wrap.innerHTML = '';
    $('noSessions').hidden = sessions.length > 0;
    const all = sessions.reduce((a, s) => a + durMs(s), 0);
    $('sessionsTotal').hidden = !sessions.length;
    $('sessionsCount').textContent = `${sessions.length} session${sessions.length === 1 ? '' : 's'}`;
    $('sessionsHours').textContent = `${hoursDec(all)} h`;
    $('sessionsSum').textContent = hm(all);
    const groups = new Map();
    sessions.forEach((s) => {
      const k = dayKey(new Date(s.start));
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    });
    groups.forEach((list, k) => {
      const total = list.reduce((a, s) => a + durMs(s), 0);
      const g = document.createElement('div');
      g.className = 'day-group';
      g.innerHTML = `<div class="day-head"><span>${dayLabel(k)}</span><span class="sum">${hm(total)}</span></div>`;
      const ul = document.createElement('ul');
      ul.className = 'session-list';
      list.forEach((s) => {
        const li = document.createElement('li');
        li.className = 'session' + (s.end ? '' : ' live');
        li.innerHTML = `<div class="line1"><span class="range">${timeStr(s.start)} → ${s.end ? timeStr(s.end) : 'now'}</span>${s.qboId ? '<span class="badge" title="Sent to QuickBooks">QB</span>' : ''}<span class="sum">${hm(durMs(s))}</span></div><div class="note"></div>`;
        li.querySelector('.note').textContent = s.end ? (s.note || 'No note') : 'Recording…';
        li.onclick = () => openSession(s.id);
        ul.appendChild(li);
      });
      g.appendChild(ul);
      wrap.appendChild(g);
    });
  }

  function weekRange() {
    const from = startOfWeek(new Date());
    from.setDate(from.getDate() + weekOffset * 7);
    const to = new Date(from); to.setDate(from.getDate() + 7);
    return { from, to };
  }

  function renderWeek(sessions) {
    const { from, to } = weekRange();
    const last = new Date(to); last.setDate(to.getDate() - 1);
    const fmt = (d) => d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    $('weekLabel').textContent = `${fmt(from)} – ${fmt(last)}, ${last.getFullYear()}`;
    const body = $('weekBody');
    body.innerHTML = '';
    let total = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(from); d.setDate(from.getDate() + i);
      const n = new Date(d); n.setDate(d.getDate() + 1);
      const list = sessions.filter((s) => { const t = new Date(s.start); return t >= d && t < n; });
      const ms = list.reduce((a, s) => a + durMs(s), 0);
      total += ms;
      const tr = document.createElement('tr');
      if (!ms) tr.className = 'zero';
      tr.innerHTML = `<td>${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</td><td>${list.length || ''}</td><td class="num">${hoursDec(ms)}</td>`;
      body.appendChild(tr);
    }
    $('weekTotal').textContent = hoursDec(total);
    renderDots(sessions, from);
  }

  // Dot grid: one block per day, one dot per 15 minutes (up to 12 h).
  function renderDots(sessions, from) {
    const grid = $('weekDots');
    const ROWS = 48;
    let html = '';
    for (let i = 0; i < 7; i++) {
      const d = new Date(from); d.setDate(from.getDate() + i);
      const n = new Date(d); n.setDate(d.getDate() + 1);
      const ms = sessions.filter((s) => { const t = new Date(s.start); return t >= d && t < n; }).reduce((a, s) => a + durMs(s), 0);
      const lit = Math.min(ROWS, Math.round(ms / 900000));
      let col = '';
      // 6 × 8 block, filled from the bottom row up.
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 6; c++) {
          const f = (7 - r) * 6 + c;
          col += `<i class="${f < lit ? (f === lit - 1 ? 'on hot' : 'on') : ''}"></i>`;
        }
      }
      const label = d.toLocaleDateString([], { weekday: 'narrow' });
      html += `<div class="dot-col" title="${d.toLocaleDateString([], { weekday: 'long' })}: ${hoursDec(ms)} h"><div class="dots">${col}</div><span>${label}</span></div>`;
    }
    grid.innerHTML = html;
  }

  // ---------- notes ----------
  let notesTimer = null;
  let notesFor = null;
  function notesStatus(p) {
    if (!p.notesUpdatedAt) return '';
    const d = new Date(p.notesUpdatedAt);
    const today = dayKey(d) === dayKey(new Date());
    return `Saved · ${today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
  }
  function renderNotes(p) {
    const ta = $('projectNotes');
    // Don't overwrite what's being typed; do refresh when switching projects or when another device changed it.
    if (notesFor !== p.id || (document.activeElement !== ta && !notesTimer)) ta.value = p.notes || '';
    notesFor = p.id;
    if (!notesTimer) $('notesStatus').textContent = notesStatus(p);
  }
  function saveNotes() {
    clearTimeout(notesTimer);
    notesTimer = null;
    if (!notesFor || !Store.project(notesFor)) return;
    const value = $('projectNotes').value;
    if (value !== (Store.project(notesFor).notes || '')) {
      Store.updateProject(notesFor, { notes: value, notesUpdatedAt: new Date().toISOString() });
    }
    $('notesStatus').textContent = notesStatus(Store.project(notesFor));
  }
  $('projectNotes').addEventListener('input', () => {
    $('notesStatus').textContent = 'Editing…';
    clearTimeout(notesTimer);
    notesTimer = setTimeout(saveNotes, 600);
  });
  $('projectNotes').addEventListener('blur', saveNotes);
  window.addEventListener('pagehide', saveNotes);

  function renderAll() { renderProjects(); renderProject(); }

  // ---------- actions ----------
  function select(id) {
    if (notesTimer) saveNotes();
    currentId = id;
    weekOffset = 0;
    localStorage.setItem('timetracker.current', id || '');
    renderAll();
  }

  $('timerBtn').onclick = () => {
    const r = Store.running();
    if (r && r.projectId === currentId) Store.stop(r.id);
    else Store.start(currentId);
  };

  $('backBtn').onclick = () => select(null);

  // Projects
  const projectDialog = $('projectDialog');
  function openProject(id) {
    editingProjectId = id;
    const p = id ? Store.project(id) : {};
    const f = $('projectForm');
    f.name.value = p.name || '';
    f.client.value = p.client || '';
    f.group.value = p.group || '';
    const groups = [...new Set([...Store.folders().map((x) => x.name), ...Store.projects().map((x) => (x.group || '').trim())].filter(Boolean))].sort();
    $('groupOptions').innerHTML = groups.map((g) => `<option value="${g.replace(/"/g, '&quot;')}"></option>`).join('');
    f.service.value = p.service || '';
    f.rate.value = p.rate ?? '';
    f.billable.checked = p.billable !== false;
    f.taxable.checked = !!p.taxable;
    f.taxCode.value = p.taxCode || localStorage.getItem('timetracker.taxCode') || '';
    $('taxCodeField').hidden = !f.taxable.checked;
    if (window.CloudUI) CloudUI.fillProjectFields(f, p);
    $('projectDialogTitle').textContent = id ? 'Edit project' : 'New project';
    $('deleteProjectBtn').hidden = !id;
    projectDialog.showModal();
  }
  $('projectForm').taxable.addEventListener('change', (e) => { $('taxCodeField').hidden = !e.target.checked; });
  // "+" menu
  const addMenu = $('addMenu');
  const setMenu = (open) => { addMenu.hidden = !open; $('addBtn').setAttribute('aria-expanded', String(open)); };
  $('addBtn').onclick = (e) => { e.stopPropagation(); setMenu(addMenu.hidden); };
  document.addEventListener('click', (e) => { if (!addMenu.hidden && !e.target.closest('.add-wrap')) setMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  $('addProjectBtn').onclick = () => { setMenu(false); openProject(null); };
  $('addFolderBtn').onclick = () => { setMenu(false); openFolder(null); };

  // Folders
  const folderDialog = $('folderDialog');
  let editingFolder = null;
  function openFolder(name) {
    editingFolder = name;
    const f = $('folderForm');
    f.name.value = name || '';
    $('folderDialogTitle').textContent = name ? 'Edit folder' : 'New folder';
    $('deleteFolderBtn').hidden = !name;
    $('folderError').hidden = true;
    folderDialog.showModal();
  }
  window.openFolder = openFolder;
  $('folderForm').addEventListener('submit', (e) => {
    if (e.submitter && e.submitter.value !== 'save') return;
    const name = e.target.name.value.trim();
    const clash = name !== editingFolder && name.toLowerCase() !== NO_GROUP.toLowerCase() &&
      Store.folders().some((f) => f.name.toLowerCase() === name.toLowerCase());
    if (!name || clash || name.toLowerCase() === NO_GROUP.toLowerCase()) {
      e.preventDefault();
      $('folderError').textContent = !name ? 'Enter a name.' : 'There’s already a folder with that name.';
      $('folderError').hidden = false;
      return;
    }
    if (editingFolder) Store.renameFolder(editingFolder, name);
    else { Store.addFolder(name); collapsed.delete(name); saveCollapsed(); }
  });
  $('deleteFolderBtn').onclick = () => {
    const n = Store.projects().filter((p) => p.group === editingFolder).length;
    const msg = n ? `Delete the folder "${editingFolder}"? Its ${n} project${n > 1 ? 's' : ''} will move to No folder.` : `Delete the folder "${editingFolder}"?`;
    if (confirm(msg)) { Store.deleteFolder(editingFolder); folderDialog.close('deleted'); }
  };
  $('editProjectBtn').onclick = () => openProject(currentId);
  projectDialog.addEventListener('close', () => {
    if (projectDialog.returnValue !== 'save') return;
    const f = $('projectForm');
    const fields = {
      name: f.name.value.trim(),
      group: f.group.value.trim(),
      client: f.client.value.trim(),
      service: f.service.value.trim(),
      rate: f.rate.value === '' ? null : Number(f.rate.value),
      billable: f.billable.checked,
      taxable: f.taxable.checked,
      taxCode: f.taxable.checked ? f.taxCode.value.trim() : '',
    };
    if (window.CloudUI) Object.assign(fields, CloudUI.readProjectFields(f));
    if (fields.taxCode) localStorage.setItem('timetracker.taxCode', fields.taxCode);
    if (!fields.name) return;
    if (fields.group) Store.addFolder(fields.group);
    if (editingProjectId) Store.updateProject(editingProjectId, fields);
    else select(Store.addProject(fields).id);
  });
  $('deleteProjectBtn').onclick = () => {
    const p = Store.project(editingProjectId);
    if (p && confirm(`Delete "${p.name}" and all its sessions?`)) {
      Store.deleteProject(p.id);
      projectDialog.close('deleted');
      select(null);
    }
  };

  // Sessions
  const sessionDialog = $('sessionDialog');
  const toTimeInput = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  function openSession(id) {
    editingSessionId = id;
    const f = $('sessionForm');
    const s = id ? Store.sessions(currentId).find((x) => x.id === id) : null;
    const base = s ? new Date(s.start) : new Date();
    f.date.value = dayKey(base);
    f.start.value = s ? toTimeInput(s.start) : '';
    f.end.value = s && s.end ? toTimeInput(s.end) : '';
    f.end.required = !(s && !s.end);
    f.note.value = s ? s.note || '' : '';
    $('sessionDialogTitle').textContent = s ? 'Edit session' : 'Add session';
    $('deleteSessionBtn').hidden = !s;
    $('sessionError').hidden = true;
    sessionDialog.showModal();
  }
  $('addSessionBtn').onclick = () => openSession(null);
  $('sessionForm').addEventListener('submit', (e) => {
    if (e.submitter && e.submitter.value !== 'save') return;
    const f = e.target;
    const [y, m, d] = f.date.value.split('-').map(Number);
    const at = (t) => { const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, d, h, mi); };
    const start = at(f.start.value);
    let end = f.end.value ? at(f.end.value) : null;
    if (end && end <= start) end.setDate(end.getDate() + 1); // crossed midnight
    if (end && end - start > 24 * 3600000) {
      e.preventDefault();
      $('sessionError').textContent = 'A session can’t be longer than 24 hours.';
      $('sessionError').hidden = false;
      return;
    }
    const fields = { start: start.toISOString(), end: end ? end.toISOString() : null, note: f.note.value.trim() };
    if (editingSessionId) Store.updateSession(editingSessionId, fields);
    else Store.addSession({ projectId: currentId, ...fields });
  });
  $('deleteSessionBtn').onclick = () => {
    if (confirm('Delete this session?')) {
      Store.deleteSession(editingSessionId);
      sessionDialog.close('deleted');
    }
  };

  // Tabs and week navigation
  document.querySelectorAll('.tab').forEach((t) => {
    t.onclick = () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
      document.querySelectorAll('.tab-panel').forEach((p) => { p.hidden = p.id !== `tab-${t.dataset.tab}`; });
    };
  });
  $('prevWeek').onclick = () => { weekOffset--; renderProject(); };
  $('nextWeek').onclick = () => { weekOffset++; renderProject(); };

  // ---------- export ----------
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const usDate = (d) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
  const safeName = (n) => n.replace(/[^\w-]+/g, '_');
  function download(name, rows) {
    const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function weekSessions() {
    const { from, to } = weekRange();
    return Store.sessions(currentId)
      .filter((s) => s.end && new Date(s.start) >= from && new Date(s.start) < to)
      .sort((a, b) => a.start.localeCompare(b.start));
  }

  // Detailed record of every session (for your files or a third-party importer).
  $('exportTimesheetBtn').onclick = () => {
    const p = Store.project(currentId);
    const { from } = weekRange();
    const rows = [['Date', 'Customer', 'Service', 'Description', 'Start', 'End', 'Hours', 'Billable', 'Taxable', 'Rate']];
    weekSessions().forEach((s) => rows.push([
      usDate(new Date(s.start)), p.client || p.name, p.service || '', s.note || p.name,
      toTimeInput(s.start), toTimeInput(s.end), hoursDec(durMs(s)), p.billable === false ? 'No' : 'Yes', p.taxable ? 'Yes' : 'No', p.rate ?? '',
    ]));
    download(`${safeName(p.name)}_timesheet_${dayKey(from)}.csv`, rows);
  };

  // Invoice CSV in the layout QuickBooks Online's "Import data → Invoices" expects.
  const invoiceDialog = $('invoiceDialog');
  function invoiceLines(p, group) {
    const sessions = weekSessions();
    const lines = [];
    if (group === 'session') {
      sessions.forEach((s) => lines.push({
        date: new Date(s.start),
        desc: `${s.note || p.name} (${timeStr(s.start)}–${timeStr(s.end)})`,
        ms: durMs(s),
      }));
    } else {
      const byDay = new Map();
      sessions.forEach((s) => {
        const k = dayKey(new Date(s.start));
        if (!byDay.has(k)) byDay.set(k, { date: startOfDay(new Date(s.start)), notes: [], ms: 0 });
        const d = byDay.get(k);
        d.ms += durMs(s);
        if (s.note && !d.notes.includes(s.note)) d.notes.push(s.note);
      });
      byDay.forEach((d) => lines.push({ date: d.date, desc: d.notes.length ? d.notes.join('; ') : p.name, ms: d.ms }));
    }
    return lines.filter((l) => l.ms > 0);
  }
  function nextInvoiceNo() {
    const last = localStorage.getItem('timetracker.lastInvoiceNo');
    if (last && /\d+$/.test(last)) return last.replace(/\d+$/, (n) => String(Number(n) + 1).padStart(n.length, '0'));
    return '1001';
  }
  $('exportInvoiceBtn').onclick = () => {
    const p = Store.project(currentId);
    const f = $('invoiceForm');
    f.number.value = nextInvoiceNo();
    f.date.value = dayKey(new Date());
    f.terms.value = localStorage.getItem('timetracker.terms') || '30';
    f.group.value = localStorage.getItem('timetracker.group') || 'day';
    const ms = weekSessions().reduce((a, s) => a + durMs(s), 0);
    const amt = p.rate ? ` · $${(Number(hoursDec(ms)) * p.rate).toFixed(2)}` : '';
    $('invoiceSummary').textContent = `${p.client || p.name} · ${$('weekLabel').textContent} · ${hoursDec(ms)} h${amt}`;
    const problems = [];
    if (!ms) problems.push('There are no finished sessions in this week.');
    if (!p.rate) problems.push('Set an hourly rate on this project (Edit) so the invoice has amounts.');
    if (p.taxable && !p.taxCode) problems.push('This project is taxable: add its sales tax code (Edit) so the importer can apply tax.');
    if (!p.client) problems.push('Tip: set the customer name on this project (Edit) to match QuickBooks exactly.');
    $('invoiceError').textContent = problems.join(' ');
    $('invoiceError').hidden = !problems.length;
    invoiceDialog.showModal();
  };
  $('invoiceForm').addEventListener('submit', (e) => {
    if (e.submitter && e.submitter.value !== 'save') return;
    const p = Store.project(currentId);
    const f = e.target;
    const lines = invoiceLines(p, f.group.value);
    if (!lines.length || !p.rate) {
      e.preventDefault();
      $('invoiceError').textContent = !lines.length ? 'There are no finished sessions in this week.' : 'Set an hourly rate on this project first (Edit).';
      $('invoiceError').hidden = false;
      return;
    }
    const [y, m, d] = f.date.value.split('-').map(Number);
    const invDate = new Date(y, m - 1, d);
    const terms = Math.max(0, parseInt(f.terms.value, 10) || 0);
    const due = new Date(invDate); due.setDate(invDate.getDate() + terms);
    const rate = Number(p.rate);
    const rows = [['InvoiceNo', 'Customer', 'InvoiceDate', 'DueDate', 'Terms', 'Memo', 'Item(Product/Service)', 'ItemDescription', 'ItemQuantity', 'ItemRate', 'ItemAmount', 'Service Date', 'Line Item Taxable', 'Sales Tax Code']];
    lines.forEach((l) => {
      const qty = Number(hoursDec(l.ms));
      rows.push([
        f.number.value.trim(), p.client || p.name, usDate(invDate), usDate(due), terms ? `Net ${terms}` : 'Due on receipt',
        `${p.name}: ${$('weekLabel').textContent}`, p.service || 'Hours', l.desc,
        qty.toFixed(2), rate.toFixed(2), (qty * rate).toFixed(2), usDate(l.date),
        p.taxable ? 'TRUE' : 'FALSE', p.taxable ? p.taxCode || '' : '',
      ]);
    });
    localStorage.setItem('timetracker.lastInvoiceNo', f.number.value.trim());
    localStorage.setItem('timetracker.terms', String(terms));
    localStorage.setItem('timetracker.group', f.group.value);
    download(`QBO_invoice_${safeName(f.number.value.trim())}_${safeName(p.name)}.csv`, rows);
  });

  // Full-fidelity backup and restore (CSV exports above are report-only).
  $('quickBackupBtn').onclick = () => $('exportBackupBtn').click();
  $('exportBackupBtn').onclick = () => {
    const backup = Store.exportBackup();
    const stamp = dayKey(new Date());
    const blob = new Blob([JSON.stringify(backup, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `time-tracker-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('backupStatus').textContent = 'Backup downloaded. Save a copy somewhere safe.';
  };
  $('importBackupBtn').onclick = () => $('backupFile').click();
  $('backupFile').addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      $('backupStatus').textContent = 'That backup file is too large to import.';
      return;
    }
    try {
      const backup = JSON.parse(await file.text());
      const projects = backup && backup.data && Array.isArray(backup.data.projects) ? backup.data.projects.length : 0;
      const sessions = backup && backup.data && Array.isArray(backup.data.sessions) ? backup.data.sessions.length : 0;
      const folders = backup && backup.data && Array.isArray(backup.data.folders) ? backup.data.folders.length : 0;
      const syncConfigured = window.Sync && window.Sync.enabled;
      const syncSignedIn = syncConfigured && window.Sync.status().email;
      const syncNote = syncSignedIn
        ? '\n\nSync is currently signed in. The cloud may merge records back after restore; sign out first if you need a clean local restore.'
        : '';
      if (!window.confirm(`Restore ${projects} projects, ${folders} folders, and ${sessions} sessions from this backup? This replaces the data stored in this browser.${syncNote}`)) return;
      Store.importBackup(backup);
      $('backupStatus').textContent = `Restored ${projects} projects, ${folders} folders, and ${sessions} sessions.`;
    } catch (error) {
      $('backupStatus').textContent = error instanceof SyntaxError
        ? 'Could not read that file as JSON.'
        : (error.message || 'Could not restore this backup.');
    }
  });

  // Used by cloud-ui.js
  window.App = {
    renderProjects,
    currentProject: () => currentId && Store.project(currentId),
    weekSessions,
    weekLabel: () => $('weekLabel').textContent,
    render: renderAll,
  };

  // ---------- boot ----------
  Store.onChange(renderAll);
  setInterval(() => {
    if (Store.running()) { renderTimer(); if (!window.__dragging) renderProjects(); }
  }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderAll(); });

  const saved = localStorage.getItem('timetracker.current');
  if (saved && Store.project(saved) && window.matchMedia('(min-width: 760px)').matches) currentId = saved;
  renderAll();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
})();
