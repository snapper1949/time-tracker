// Data layer. Everything is kept in one object and saved to localStorage.
// Sync (step 4) will replace load/save with a cloud-backed version; the rest of
// the app only talks to this file.
(function () {
  const KEY = 'timetracker.v1';
  const DIRTY_KEY = 'timetracker.dirty';

  const empty = () => ({ projects: [], sessions: [], folders: [] });

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return empty();
      const data = JSON.parse(raw);
      return { projects: data.projects || [], sessions: data.sessions || [], folders: data.folders || [] };
    } catch (e) {
      console.error('Could not read saved data', e);
      return empty();
    }
  }

  let data = load();
  const listeners = new Set();

  // Ids edited on this device that the cloud hasn't stored yet.
  let dirty = new Set(JSON.parse(localStorage.getItem(DIRTY_KEY) || '[]'));
  const saveDirty = () => localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));
  const changeListeners = new Set();

  function save(changed) {
    if (changed) { dirty.add(changed.id); saveDirty(); }
    localStorage.setItem(KEY, JSON.stringify(data));
    listeners.forEach((fn) => fn());
    if (changed) changeListeners.forEach((fn) => fn());
  }

  const uid = () =>
    (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const now = () => new Date().toISOString();

  // Another tab or window changed the data.
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      data = load();
      dirty = new Set(JSON.parse(localStorage.getItem(DIRTY_KEY) || '[]'));
      listeners.forEach((fn) => fn());
    }
  });

  window.Store = {
    onChange(fn) { listeners.add(fn); },
    // Fires only for edits made on this device (used to trigger a sync push).
    onLocalEdit(fn) { changeListeners.add(fn); },

    // ---- sync support ----
    dirtyRecords() {
      const out = [];
      data.projects.forEach((p) => dirty.has(p.id) && out.push({ kind: 'project', rec: p }));
      data.sessions.forEach((s) => dirty.has(s.id) && out.push({ kind: 'session', rec: s }));
      data.folders.forEach((f) => dirty.has(f.id) && out.push({ kind: 'folder', rec: f }));
      return out;
    },
    allRecords() {
      return [
        ...data.projects.map((rec) => ({ kind: 'project', rec })),
        ...data.sessions.map((rec) => ({ kind: 'session', rec })),
        ...data.folders.map((rec) => ({ kind: 'folder', rec })),
      ];
    },
    markClean(ids) {
      ids.forEach((id) => dirty.delete(id));
      saveDirty();
    },
    markAllDirty() {
      this.allRecords().forEach(({ rec }) => dirty.add(rec.id));
      saveDirty();
    },
    // Merge records from the cloud; the newer edit wins.
    applyRemote(rows) {
      let changed = false;
      rows.forEach(({ kind, data: rec }) => {
        const list = kind === 'project' ? data.projects : kind === 'folder' ? data.folders : data.sessions;
        const i = list.findIndex((x) => x.id === rec.id);
        if (i === -1) { list.push(rec); changed = true; }
        else if ((rec.updatedAt || '') > (list[i].updatedAt || '')) {
          list[i] = rec; dirty.delete(rec.id); changed = true;
        }
      });
      if (changed) {
        saveDirty();
        // Never keep two timers running after merging devices.
        const running = data.sessions.filter((s) => !s.end && !s.deletedAt).sort((a, b) => b.start.localeCompare(a.start));
        running.slice(1).forEach((s) => { s.end = now(); s.updatedAt = now(); dirty.add(s.id); });
        save();
      }
      return changed;
    },
    exportBackup() {
      return {
        app: 'Time Tracker',
        format: 'time-tracker-backup',
        version: 1,
        exportedAt: now(),
        data: JSON.parse(JSON.stringify(data)),
      };
    },
    importBackup(backup) {
      if (!backup || backup.format !== 'time-tracker-backup' || backup.version !== 1 ||
          !backup.data || !Array.isArray(backup.data.projects) ||
          !Array.isArray(backup.data.sessions) || !Array.isArray(backup.data.folders)) {
        throw new Error('This file is not a supported Time Tracker backup.');
      }
      const validRecord = (rec) => rec && typeof rec === 'object' && typeof rec.id === 'string' && rec.id;
      if (![...backup.data.projects, ...backup.data.sessions, ...backup.data.folders].every(validRecord)) {
        throw new Error('The backup contains an invalid record.');
      }
      if (!backup.data.projects.every((p) => typeof p.name === 'string') ||
          !backup.data.sessions.every((s) => typeof s.projectId === 'string' && typeof s.start === 'string') ||
          !backup.data.folders.every((f) => typeof f.name === 'string')) {
        throw new Error('The backup is missing required project, session, or folder details.');
      }
      data = JSON.parse(JSON.stringify(backup.data));
      dirty = new Set();
      this.allRecords().forEach(({ rec }) => dirty.add(rec.id));
      saveDirty();
      save();
      changeListeners.forEach((fn) => fn());
    },


    projects() {
      return data.projects.filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
    },
    project(id) { return data.projects.find((p) => p.id === id && !p.deletedAt); },

    // Folders: named groups for projects. A project stores its folder's name in
    // `group`; folder records let a folder exist while it's empty.
    folders() {
      return data.folders.filter((f) => !f.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
    },
    addFolder(name) {
      name = name.trim();
      const existing = this.folders().find((f) => f.name.toLowerCase() === name.toLowerCase());
      if (existing) return existing;
      const f = { id: uid(), name, createdAt: now(), updatedAt: now() };
      data.folders.push(f);
      save(f);
      return f;
    },
    renameFolder(oldName, name) {
      name = name.trim();
      if (!name || name === oldName) return;
      const t = now();
      let f = data.folders.find((x) => x.name === oldName && !x.deletedAt);
      if (f) { Object.assign(f, { name, updatedAt: t }); dirty.add(f.id); }
      else this.addFolder(name);
      data.projects.filter((p) => p.group === oldName && !p.deletedAt).forEach((p) => {
        Object.assign(p, { group: name, updatedAt: t });
        dirty.add(p.id);
      });
      save(f || data.folders[data.folders.length - 1]);
    },
    deleteFolder(name) {
      // Projects inside move to "No folder"; nothing else is deleted.
      const t = now();
      data.folders.filter((x) => x.name === name && !x.deletedAt).forEach((f) => {
        Object.assign(f, { deletedAt: t, updatedAt: t });
        dirty.add(f.id);
      });
      data.projects.filter((p) => p.group === name && !p.deletedAt).forEach((p) => {
        Object.assign(p, { group: '', updatedAt: t });
        dirty.add(p.id);
      });
      saveDirty();
      save();
      changeListeners.forEach((fn) => fn());
    },

    addProject(fields) {
      const p = { id: uid(), createdAt: now(), updatedAt: now(), billable: true, ...fields };
      data.projects.push(p);
      save(p);
      return p;
    },
    updateProject(id, fields) {
      const p = data.projects.find((x) => x.id === id);
      if (!p) return;
      Object.assign(p, fields, { updatedAt: now() });
      save(p);
    },
    deleteProject(id) {
      // Soft delete so sync can propagate it later.
      const t = now();
      const p = data.projects.find((x) => x.id === id);
      if (p) Object.assign(p, { deletedAt: t, updatedAt: t });
      data.sessions.filter((s) => s.projectId === id && !s.deletedAt).forEach((s) => {
        Object.assign(s, { deletedAt: t, updatedAt: t });
        dirty.add(s.id);
      });
      if (p) save(p);
    },

    sessions(projectId) {
      return data.sessions
        .filter((s) => s.projectId === projectId && !s.deletedAt)
        .sort((a, b) => b.start.localeCompare(a.start));
    },
    running() { return data.sessions.find((s) => !s.end && !s.deletedAt); },

    start(projectId) {
      const r = this.running();
      if (r) this.stop(r.id); // only one timer at a time
      const s = { id: uid(), projectId, start: now(), end: null, note: '', createdAt: now(), updatedAt: now() };
      data.sessions.push(s);
      save(s);
      return s;
    },
    stop(id) {
      const s = data.sessions.find((x) => x.id === id);
      if (s && !s.end) { s.end = now(); s.updatedAt = now(); save(s); }
    },
    addSession(fields) {
      const s = { id: uid(), createdAt: now(), updatedAt: now(), note: '', ...fields };
      data.sessions.push(s);
      save(s);
      return s;
    },
    updateSession(id, fields) {
      const s = data.sessions.find((x) => x.id === id);
      if (!s) return;
      Object.assign(s, fields, { updatedAt: now() });
      save(s);
    },
    deleteSession(id) {
      const s = data.sessions.find((x) => x.id === id);
      if (s) { const t = now(); Object.assign(s, { deletedAt: t, updatedAt: t }); save(s); }
    },
  };
})();
