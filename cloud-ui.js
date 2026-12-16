// Settings dialog: sign-in for sync, QuickBooks connection, and the
// "Send week to QuickBooks" button.
(function () {
  const $ = (id) => document.getElementById(id);
  const LISTS_KEY = 'timetracker.qboLists';
  const STATUS_KEY = 'timetracker.qboStatus';
  let qboStatus = JSON.parse(localStorage.getItem(STATUS_KEY) || 'null');
  let lists = JSON.parse(localStorage.getItem(LISTS_KEY) || 'null');
  let pendingEmail = '';

  const showErr = (el, msg) => { $(el).textContent = msg || ''; $(el).hidden = !msg; };
  const qboReady = () => !!(Sync.enabled && Sync.status().email && qboStatus && qboStatus.connected);

  // ---------- sync status ----------
  function renderSync() {
    const st = Sync.status();
    const line = $('syncStatus');
    line.classList.toggle('error', st.state === 'error');
    line.classList.toggle('idle', st.state === 'off' || st.state === 'signed-out');
    line.textContent = {
      off: 'This device only',
      'signed-out': 'Not syncing',
      syncing: 'Syncing…',
      synced: 'Synced',
      error: 'Sync problem',
    }[st.state] || '';
    line.title = st.error || '';

    $('syncOff').hidden = Sync.enabled;
    $('syncSignedOut').hidden = !Sync.enabled || !!st.email;
    $('syncSignedIn').hidden = !st.email;
    $('qboSection').hidden = !st.email;
    if (st.email) {
      $('syncEmail').textContent = `Signed in as ${st.email}`;
      $('syncDetail').textContent = st.state === 'error'
        ? `Last sync failed: ${st.error}`
        : st.lastSynced ? `Last synced ${st.lastSynced.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '';
    }
    renderQbo();
  }

  // ---------- QuickBooks ----------
  function renderQbo() {
    const connected = qboReady();
    $('qboDisconnected').hidden = connected;
    $('qboConnected').hidden = !connected;
    if (connected) {
      $('qboCompany').textContent = qboStatus.company || 'Connected';
      $('qboEnv').textContent = qboStatus.environment === 'production' ? '' : '(sandbox test company)';
      const sel = $('qboWorker');
      const current = qboStatus.settings && qboStatus.settings.worker;
      sel.innerHTML = '<option value="">Choose…</option>';
      ((lists && lists.workers) || []).forEach((w) => {
        const o = new Option(`${w.name} (${w.type.toLowerCase()})`, `${w.type}:${w.id}`);
        if (current && current.id === w.id && current.type === w.type) o.selected = true;
        sel.add(o);
      });
    }
    const p = window.App && App.currentProject();
    $('sendQboBtn').hidden = !(connected && p);
  }

  async function refreshQbo(withLists) {
    if (!Sync.enabled || !Sync.status().email) return;
    try {
      qboStatus = await Sync.qbo('status');
      localStorage.setItem(STATUS_KEY, JSON.stringify(qboStatus));
      if (qboStatus.connected && (withLists || !lists)) {
        lists = await Sync.qbo('lists');
        localStorage.setItem(LISTS_KEY, JSON.stringify(lists));
      }
      showErr('qboError', '');
    } catch (e) {
      showErr('qboError', e.message);
    }
    renderQbo();
  }

  $('qboConnectBtn').onclick = async () => {
    try {
      const { url } = await Sync.qbo('connect');
      location.href = url;
    } catch (e) { showErr('qboError', e.message); }
  };
  $('qboDisconnectBtn').onclick = async () => {
    if (!confirm('Disconnect QuickBooks? Hours already sent stay in QuickBooks.')) return;
    try { await Sync.qbo('disconnect'); } catch (e) { showErr('qboError', e.message); }
    qboStatus = { connected: false }; lists = null;
    localStorage.removeItem(LISTS_KEY); localStorage.removeItem(STATUS_KEY);
    renderQbo();
  };
  $('qboRefreshBtn').onclick = () => refreshQbo(true);
  $('qboWorker').onchange = async (e) => {
    const [type, id] = e.target.value.split(':');
    try {
      const r = await Sync.qbo('settings', { settings: { worker: id ? { type, id } : null } });
      qboStatus.settings = r.settings;
      localStorage.setItem(STATUS_KEY, JSON.stringify(qboStatus));
    } catch (err) { showErr('qboError', err.message); }
  };

  // Project dialog fields
  function fillSelect(sel, items, value, label) {
    sel.innerHTML = `<option value="">${label}</option>`;
    items.forEach((x) => { const o = new Option(x.name, x.id); if (x.id === value) o.selected = true; sel.add(o); });
  }
  window.CloudUI = {
    fillProjectFields(f, p) {
      const show = qboReady() && lists;
      $('qboProjectFields').hidden = !show;
      if (!show) return;
      fillSelect(f.qboCustomer, lists.customers || [], p.qboCustomerId, 'Choose customer…');
      fillSelect(f.qboItem, lists.items || [], p.qboItemId, 'Choose service…');
    },
    readProjectFields(f) {
      if ($('qboProjectFields').hidden) return {};
      const name = (sel) => (sel.selectedIndex > 0 ? sel.options[sel.selectedIndex].text : '');
      const out = { qboCustomerId: f.qboCustomer.value || null, qboItemId: f.qboItem.value || null };
      // Keep the CSV columns in step with what's chosen in QuickBooks.
      if (out.qboCustomerId) out.client = name(f.qboCustomer);
      if (out.qboItemId) out.service = name(f.qboItem);
      return out;
    },
  };

  // Send the selected week's sessions as QuickBooks time activities.
  const pad = (n) => String(n).padStart(2, '0');
  function localIso(d) {
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
      `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  }
  const msg = (t) => { $('sendQboMsg').textContent = t; $('sendQboMsg').hidden = !t; };

  $('sendQboBtn').onclick = async () => {
    const p = App.currentProject();
    if (!p) return;
    if (!p.qboCustomerId || !p.qboItemId) {
      msg('Choose this project’s QuickBooks customer and service first (Edit).');
      return;
    }
    if (!(qboStatus.settings && qboStatus.settings.worker)) {
      msg('Choose who the time is recorded for in Settings → QuickBooks first.');
      return;
    }
    const all = App.weekSessions();
    const todo = all.filter((s) => !s.qboId);
    if (!todo.length) { msg(all.length ? 'Everything this week is already in QuickBooks.' : 'No finished sessions this week.'); return; }
    if (!confirm(`Send ${todo.length} session${todo.length > 1 ? 's' : ''} from ${App.weekLabel()} to QuickBooks as ${p.billable === false ? 'non-billable' : 'billable'} time?`)) return;

    $('sendQboBtn').disabled = true;
    msg('Sending…');
    try {
      const items = todo.map((s) => {
        const start = new Date(s.start);
        return {
          id: s.id,
          date: localIso(start).slice(0, 10),
          start: localIso(start),
          end: localIso(new Date(s.end)),
          description: s.note || p.name,
          customerId: p.qboCustomerId,
          itemId: p.qboItemId,
          rate: p.rate,
          billable: p.billable !== false,
          taxable: !!p.taxable,
        };
      });
      const { results } = await Sync.qbo('send', { items });
      let ok = 0;
      const errors = [];
      results.forEach((r) => {
        if (r.qboId) { Store.updateSession(r.id, { qboId: r.qboId, qboSentAt: new Date().toISOString() }); ok++; }
        else errors.push(r.error);
      });
      msg(errors.length
        ? `Sent ${ok} of ${results.length}. QuickBooks said: ${errors[0]}`
        : `Sent ${ok} session${ok > 1 ? 's' : ''}. In QuickBooks, create an invoice for ${p.client || 'the customer'} and add the billable time.`);
    } catch (e) {
      msg(`Couldn’t send: ${e.message}`);
    } finally {
      $('sendQboBtn').disabled = false;
    }
  };

  // ---------- sign-in ----------
  const form = $('settingsForm');
  $('settingsBtn').onclick = () => {
    renderSync();
    $('settingsDialog').showModal();
    refreshQbo(false);
  };
  $('sendCodeBtn').onclick = async () => {
    const email = form.email.value.trim();
    if (!email) return showErr('authError', 'Enter your email.');
    try {
      $('sendCodeBtn').disabled = true;
      await Sync.sendCode(email);
      pendingEmail = email;
      $('codeRow').hidden = false;
      $('verifyCodeBtn').hidden = false;
      $('sendCodeBtn').textContent = 'Resend';
      showErr('authError', '');
    } catch (e) {
      showErr('authError', e.message);
    } finally {
      $('sendCodeBtn').disabled = false;
    }
  };
  $('verifyCodeBtn').onclick = async () => {
    try {
      await Sync.verifyCode(pendingEmail || form.email.value.trim(), form.code.value.trim());
      form.code.value = '';
      $('codeRow').hidden = true;
      $('verifyCodeBtn').hidden = true;
      $('sendCodeBtn').textContent = 'Email me a code';
      showErr('authError', '');
      refreshQbo(false);
    } catch (e) {
      showErr('authError', e.message);
    }
  };
  $('syncNowBtn').onclick = () => Sync.syncNow();
  $('signOutBtn').onclick = async () => {
    if (!confirm('Sign out on this device? Your data stays here and in the cloud.')) return;
    await Sync.signOut();
    qboStatus = null; localStorage.removeItem(STATUS_KEY);
    renderSync();
  };

  // Back from QuickBooks sign-in
  const params = new URLSearchParams(location.search);
  if (params.has('qbo')) {
    const ok = params.get('qbo') === 'connected';
    history.replaceState(null, '', location.pathname);
    setTimeout(() => {
      $('settingsDialog').showModal();
      showErr('qboError', ok ? '' : `QuickBooks didn’t connect: ${params.get('qbo_message') || 'unknown error'}`);
      refreshQbo(true);
    }, 300);
  }

  let fetchedFor = null;
  Sync.onChange(() => {
    renderSync();
    const email = Sync.status().email;
    if (email && fetchedFor !== email) { fetchedFor = email; refreshQbo(false); }
  });
  Store.onChange(renderQbo);
  renderSync();
})();
