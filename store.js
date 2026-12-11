// Data layer. Everything is kept in one object and saved to localStorage.
// Sync (step 4) will replace load/save with a cloud-backed version; the rest of
// the app only talks to this file.
(function () {
  const KEY = 'timetracker.v1';

  const empty = () => ({ projects: [], sessions: [] });

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return empty();
      const data = JSON.parse(raw);
      return { projects: data.projects || [], sessions: data.sessions || [] };
    } catch (e) {
      console.error('Could not read saved data', e);
      return empty();
    }
  }

  let data = load();
  const listeners = new Set();

  function save() {
    localStorage.setItem(KEY, JSON.stringify(data));
    listeners.forEach((fn) => fn());
  }

  const uid = () =>
    (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const now = () => new Date().toISOString();

  // Another tab or window changed the data.
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      data = load();
      listeners.forEach((fn) => fn());
    }
  });

  window.Store = {
    onChange(fn) { listeners.add(fn); },

    projects() {
      return data.projects.filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
    },
    project(id) { return data.projects.find((p) => p.id === id && !p.deletedAt); },

    addProject(fields) {
      const p = { id: uid(), createdAt: now(), updatedAt: now(), billable: true, ...fields };
      data.projects.push(p);
      save();
      return p;
    },
    updateProject(id, fields) {
      const p = data.projects.find((x) => x.id === id);
      if (!p) return;
      Object.assign(p, fields, { updatedAt: now() });
      save();
    },
    deleteProject(id) {
      // Soft delete so sync can propagate it later.
      const t = now();
      const p = data.projects.find((x) => x.id === id);
      if (p) Object.assign(p, { deletedAt: t, updatedAt: t });
      data.sessions.filter((s) => s.projectId === id).forEach((s) => Object.assign(s, { deletedAt: t, updatedAt: t }));
      save();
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
      save();
      return s;
    },
    stop(id) {
      const s = data.sessions.find((x) => x.id === id);
      if (s && !s.end) { s.end = now(); s.updatedAt = now(); save(); }
    },
    addSession(fields) {
      const s = { id: uid(), createdAt: now(), updatedAt: now(), note: '', ...fields };
      data.sessions.push(s);
      save();
      return s;
    },
    updateSession(id, fields) {
      const s = data.sessions.find((x) => x.id === id);
      if (!s) return;
      Object.assign(s, fields, { updatedAt: now() });
      save();
    },
    deleteSession(id) {
      const s = data.sessions.find((x) => x.id === id);
      if (s) { const t = now(); Object.assign(s, { deletedAt: t, updatedAt: t }); save(); }
    },
  };
})();
