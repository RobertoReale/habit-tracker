  /* ================= THE ORDER OF THE ITEMS ================= */

  /**
   * The items of a block as they are listed, in Items and everywhere else. The habits are one list, in the order of the
   * user. The symptoms keep the headings of a list of your own, where there are some.
   */
  function listGroups(items, block) {
    if (block === 'habits') return items.length > 0 ? [{ label: '', items: items }] : [];
    return splitByGroup(items, block);
  }

  /** The visible items of a block. A detail is shown inside its symptom, so on its own only if that symptom is hidden. */
  function mainItems(block) {
    var visible = Analytics.getFilteredItems(state.configItems, { block: block, includeHidden: false });
    return visible.filter(function (v) { return !visible.some(function (p) { return p.item_id === v.parent_id; }); });
  }

  /** The items this one can change place with, itself included. */
  function getSiblings(item) {
    return listGroups(mainItems(item.block), item.block).filter(function (g) { return g.items.indexOf(item) !== -1; })
      .map(function (g) { return g.items; })[0] || [];
  }

  /** Puts these items in this order, in the places they already take. All the others, hidden ones included, stay where they are. */
  function placeItems(block, ids) {
    var next = 0;
    var n = 0;
    listGroups(Analytics.getFilteredItems(state.configItems, { block: block, includeHidden: true }), block).forEach(function (g) {
      g.items.map(function (v) {
        return ids.indexOf(v.item_id) === -1 ? v : getItemById(ids[next++]);
      }).forEach(function (v) { v.order = ++n; });
    });
  }

  /** The numbers follow the order shown in Items, so Today and Month have the same one. */
  function renumber(block) {
    placeItems(block, []);
  }

  /** One place up (-1) or down (1). */
  function moveItem(item, dir) {
    var ids = getSiblings(item).map(function (v) { return v.item_id; });
    var from = ids.indexOf(item.item_id);
    var to = from + dir;
    if (from === -1 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    placeItems(item.block, ids);
    adapter.saveConfigItems(state.configItems);
    render();
  }

  /** Opens Items on this one. */
  function showInList(id) {
    state.listOpenId = id;
    showTab('list');
    var row = document.querySelector('.list-item-row[data-item="' + CSS.escape(id) + '"]');
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    row.classList.add('found');
  }

  function isDragging() {
    return document.documentElement.classList.contains('dragging');
  }

  /**
   * Dragging a row by its handle, with a finger or the mouse. The other rows move around it: it never leaves the page
   * itself, or the browser would think the finger was lifted.
   */
  function setupDragging() {
    var EDGE = 80; // this close to the top or the bottom, the page scrolls
    var drag = null;

    function place() {
      var row = drag.row;
      var list = row.parentElement;
      var height = row.offsetHeight;
      var wanted = drag.y - drag.grab;
      var prev = row.previousElementSibling;
      var next = row.nextElementSibling;
      while (prev && wanted < prev.getBoundingClientRect().top + prev.offsetHeight / 2) {
        list.insertBefore(prev, row.nextSibling);
        prev = row.previousElementSibling;
      }
      while (next && wanted + height > next.getBoundingClientRect().top + next.offsetHeight / 2) {
        list.insertBefore(next, row);
        next = row.nextElementSibling;
      }
      var box = list.getBoundingClientRect();
      var natural = row.getBoundingClientRect().top - drag.shift;
      drag.shift = Math.max(box.top, Math.min(box.bottom - height, wanted)) - natural;
      row.style.transform = 'translateY(' + drag.shift + 'px)';
    }

    function step(now) {
      if (!drag) return;
      var passed = Math.min(100, now - (drag.at || now)); // as fast on a phone that draws less often
      drag.at = now;
      if (!drag.row.isConnected) return stop(false); // redrawn, for example by a change from another device
      var nav = document.querySelector('.mobile-nav');
      var top = document.querySelector('.app-header').getBoundingClientRect().bottom + EDGE;
      var bottom = (nav && nav.offsetHeight ? nav.getBoundingClientRect().top : window.innerHeight) - EDGE;
      var by = drag.y < top ? drag.y - top : drag.y > bottom ? drag.y - bottom : 0;
      if (drag.moved && by) window.scrollBy(0, Math.max(-1, Math.min(1, by / 70)) * passed * 0.85);
      if (drag.moved) place();
      drag.frame = requestAnimationFrame(step);
    }

    function stop(isDone) {
      var row = drag.row;
      var list = row.parentElement;
      var moved = drag.moved;
      cancelAnimationFrame(drag.frame);
      if (isDone && moved && row.isConnected) place();
      drag = null;
      document.documentElement.classList.remove('dragging');
      if (!moved || !row.isConnected) return;
      if (isDone) {
        var item = getItemById(row.getAttribute('data-item'));
        placeItems(item.block, Array.prototype.map.call(list.children, function (r) { return r.getAttribute('data-item'); }));
        adapter.saveConfigItems(state.configItems);
      }
      render();
    }

    document.addEventListener('pointerdown', function (e) {
      var handle = e.target.closest('.drag-handle');
      if (!handle || drag || e.button !== 0) return;
      e.preventDefault(); // no text gets selected
      var row = handle.closest('.list-item-row');
      drag = { row: row, pointer: e.pointerId, from: e.clientY, y: e.clientY, grab: e.clientY - row.getBoundingClientRect().top, shift: 0, moved: false, frame: 0, at: 0 };
      drag.frame = requestAnimationFrame(step);
    });

    document.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.pointer) return;
      drag.y = e.clientY;
      if (drag.moved || Math.abs(drag.y - drag.from) < 4) return;
      drag.moved = true;
      drag.row.classList.add('dragged');
      document.documentElement.classList.add('dragging');
    });

    document.addEventListener('pointerup', function (e) { if (drag && e.pointerId === drag.pointer) stop(true); });
    document.addEventListener('pointercancel', function (e) { if (drag && e.pointerId === drag.pointer) stop(false); });
  }
