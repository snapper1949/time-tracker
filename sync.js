// Cloud sync and QuickBooks calls (Supabase). Without config the app stays
// device-only and everything here is a no-op.
(function () {
  const cfg = window.TT_CONFIG || {};
  const enabled = !!(cfg.supabaseUrl && cfg.supabaseKey && window.supabase);
  const CURSOR_KEY = 'timetracker.cursor';
  const listeners = new Set();
  let client = null;
  let user = null;
  let state = enabled ? 'signed-out' : 'off'; // off | signed-out | syncing | synced | error
  let lastError = '';
  let lastSynced = null;
  let pushTimer = null;
  let running = false;
  let again = false;

  const emit = () => listeners.forEach((fn) => fn());
  const set = (s, err = '') => { state = s; lastError = err; emit(); };

  async function pull() {
    const cursor = localStorage.getItem(CURSOR_KEY);
    let q = client.from('records').select('kind,data,changed_at').order('changed_at', { ascending: true }).limit(1000);
    // Small overlap so edits committed out of order aren't missed.
    if (cursor) q = q.gt('changed_at', new Date(new Date(cursor).getTime() - 5000).toISOString());
    for (;;) {
      const { data, error } = await q;
      if (error) throw error;
      if (!data.length) break;
      Store.applyRemote(data);
      const last = data[data.length - 1].changed_at;
      localStorage.setItem(CURSOR_KEY, last);
      if (data.length < 1000) break;
      q = client.from('records').select('kind,data,changed_at').order('changed_at', { ascending: true }).limit(1000).gt('changed_at', last);
    }
  }

  async function push() {
    const recs = Store.dirtyRecords();
    for (let i = 0; i < recs.length; i += 200) {
      const batch = recs.slice(i, i + 200);
      const items = batch.map(({ kind, rec }) => ({ id: rec.id, kind, data: rec, updated_at: rec.updatedAt || rec.createdAt }));
      const { error } = await client.rpc('push_records', { items });
      if (error) throw error;
      Store.markClean(batch.map((b) => b.rec.id));
    }
  }

  async function syncNow() {
    if (!enabled || !user) return;
    if (running) { again = true; return; }
    running = true;
    set('syncing');
    try {
      await push();
      await pull();
      lastSynced = new Date();
      set('synced');
    } catch (e) {
      console.error('Sync failed', e);
      set('error', e.message || String(e));
    } finally {
      running = false;
      if (again) { again = false; syncNow(); }
    }
  }

  function onUser(u) {
    const changedUser = (u && u.id) !== (user && user.id);
    user = u;
    if (!u) { set('signed-out'); return; }
    if (changedUser) {
      const prev = localStorage.getItem('timetracker.syncUser');
      if (prev !== u.id) {
        // First sign-in on this device (or a different account): upload what's here.
        localStorage.removeItem(CURSOR_KEY);
        Store.markAllDirty();
        localStorage.setItem('timetracker.syncUser', u.id);
      }
    }
    syncNow();
  }

  if (enabled) {
    client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    client.auth.getSession().then(({ data }) => onUser(data.session ? data.session.user : null));
    client.auth.onAuthStateChange((_e, session) => onUser(session ? session.user : null));
    Store.onLocalEdit(() => { clearTimeout(pushTimer); pushTimer = setTimeout(syncNow, 800); });
    setInterval(() => { if (!document.hidden) syncNow(); }, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
    window.addEventListener('online', syncNow);
  }

  async function qbo(action, args = {}) {
    if (!enabled || !user) throw new Error('Sign in to sync first.');
    const { data, error } = await client.functions.invoke('qbo', { body: { action, ...args } });
    if (error) {
      let msg = error.message;
      try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch (_) {}
      throw new Error(msg);
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  }

  window.Sync = {
    enabled,
    onChange(fn) { listeners.add(fn); },
    status() { return { state, error: lastError, lastSynced, email: user ? user.email : null }; },
    syncNow,
    async sendCode(email) {
      const { error } = await client.auth.signInWithOtp({
        email, options: { emailRedirectTo: location.origin + location.pathname },
      });
      if (error) throw error;
    },
    async verifyCode(email, token) {
      const { error } = await client.auth.verifyOtp({ email, token, type: 'email' });
      if (error) throw error;
    },
    async signOut() {
      await client.auth.signOut();
      localStorage.removeItem(CURSOR_KEY);
    },
    qbo,
  };
})();
