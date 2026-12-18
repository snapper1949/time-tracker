// Drag projects between groups. Mouse: press and move. Touch: press and hold,
// then move. Uses pointer events so it works the same on Mac, iPad and iPhone.
(function () {
  const list = document.getElementById('projectList');
  const zone = document.getElementById('newGroupZone');
  const ungroup = document.getElementById('ungroupZone');
  const zones = document.getElementById('dropZones');
  const HOLD_MS = 350;
  const MOVE_PX = 6;

  let pending = null; // { id, x, y, pointerId, type, timer, row }
  let drag = null;    // { id, ghost, target }

  const preventScroll = (e) => { if (drag) e.preventDefault(); };
  document.addEventListener('touchmove', preventScroll, { passive: false });

  list.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.project-item');
    if (!row || e.button > 0) return;
    pending = { id: row.dataset.id, x: e.clientX, y: e.clientY, type: e.pointerType, row };
    if (e.pointerType !== 'mouse') {
      row.classList.add('holding');
      pending.timer = setTimeout(() => start(e.clientX, e.clientY), HOLD_MS);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (drag) { move(e.clientX, e.clientY); return; }
    if (!pending) return;
    const far = Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > MOVE_PX;
    if (!far) return;
    if (pending.type === 'mouse') start(e.clientX, e.clientY);
    else cancelPending(); // finger moved before the hold: it's a scroll
  });

  window.addEventListener('pointerup', (e) => { if (drag) drop(); cancelPending(); });
  window.addEventListener('pointercancel', () => { if (!drag) cancelPending(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) end(); });
  list.addEventListener('contextmenu', (e) => { if (pending || drag) e.preventDefault(); });

  function cancelPending() {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.row.classList.remove('holding');
    pending = null;
  }

  function start(x, y) {
    const p = pending && Store.project(pending.id);
    if (!p) return cancelPending();
    const row = pending.row;
    row.classList.remove('holding');
    clearTimeout(pending.timer);
    pending = null;
    window.__dragging = true;
    if (navigator.vibrate) navigator.vibrate(10);

    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.textContent = p.name;
    document.body.appendChild(ghost);
    document.body.classList.add('dragging');
    zones.hidden = false;
    // Offer "Remove from group" only when there's no "No group" section to drop on.
    ungroup.hidden = !p.group || !!list.querySelector('.group[data-group=""]');
    row.classList.add('drag-source');
    drag = { id: p.id, ghost, target: null };
    move(x, y);
  }

  function move(x, y) {
    drag.ghost.style.transform = `translate(${x + 12}px, ${y - 18}px)`;
    const el = document.elementFromPoint(x, y);
    let target = null;
    if (el && el.closest('#newGroupZone')) target = { el: zone, newGroup: true };
    else if (el && el.closest('#ungroupZone') && !ungroup.hidden) target = { el: ungroup, group: '' };
    else {
      const g = el && el.closest('.group');
      if (g && list.contains(g)) target = { el: g, group: g.dataset.group };
    }
    document.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
    if (target) target.el.classList.add('drop-target');
    drag.target = target;

    // Auto-scroll the list near its edges.
    const r = list.getBoundingClientRect();
    if (y < r.top + 30) list.scrollTop -= 8;
    else if (y > r.bottom - 30) list.scrollTop += 8;
  }

  function drop() {
    const { id, target } = drag;
    end();
    if (!target) return;
    const p = Store.project(id);
    if (!p) return;
    let group = target.group;
    if (target.newGroup) {
      group = (prompt('Name for the new folder:') || '').trim();
      if (!group) return;
      Store.addFolder(group);
    }
    if ((p.group || '') !== group) Store.updateProject(id, { group });
  }

  function end() {
    if (!drag) return;
    drag.ghost.remove();
    document.body.classList.remove('dragging');
    document.querySelectorAll('.drop-target, .drag-source').forEach((n) => n.classList.remove('drop-target', 'drag-source'));
    zones.hidden = true;
    drag = null;
    window.__dragging = false;
    // Swallow the click that follows the drop.
    window.__justDragged = true;
    setTimeout(() => { window.__justDragged = false; App.renderProjects(); }, 0);
  }
})();
