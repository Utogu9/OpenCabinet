// Local command palette: no catalog requests, artwork loading or game launches.
(() => {
  function normalize(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }
  function indexEntries(entries) {
    return entries.map((entry, order) => ({ ...entry, order, titleKey: normalize(entry.title),
      searchKey: normalize([entry.title, entry.detail, entry.keywords].filter(Boolean).join(' ')) }));
  }
  function search(entries, query, limit = 40) {
    const key = normalize(query), tokens = key.split(' ').filter(Boolean);
    if (!key) return entries.slice(0, limit);
    return entries.filter(entry => tokens.every(token => entry.searchKey.includes(token)))
      .map(entry => ({ entry, rank: entry.titleKey === key ? 0 : entry.titleKey.startsWith(key) ? 1
        : tokens.every(token => entry.titleKey.split(' ').some(word => word.startsWith(token))) ? 2
        : entry.titleKey.includes(key) ? 3 : 4 + tokens.filter(token => !entry.titleKey.includes(token)).length }))
      .sort((a, b) => a.rank - b.rank || a.entry.order - b.entry.order).slice(0, limit).map(result => result.entry);
  }
  function create({ document, getEntries, isBlocked = () => false, onError = console.error }) {
    const t = (...args) => globalThis.OpenCabinetI18n.t(...args);
    const dialog = document.getElementById('action-search-dialog');
    const input = document.getElementById('action-search-input');
    const list = document.getElementById('action-search-results');
    const status = document.getElementById('action-search-status');
    const trigger = document.getElementById('btn-action-search');
    const closeButton = document.getElementById('btn-close-action-search');
    let entries = [], results = [], selected = -1, opener = null, executing = false;
    function close() { if (dialog.open) dialog.close(); }
    function select(index, scroll = true) {
      selected = results.length ? Math.max(0, Math.min(index, results.length - 1)) : -1;
      [...list.children].forEach((row, i) => row.setAttribute('aria-selected', String(i === selected)));
      const row = list.children[selected];
      if (row) {
        input.setAttribute('aria-activedescendant', row.id);
        if (scroll) row.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    }
    async function activate(index) {
      const entry = results[index];
      if (!entry || executing || !dialog.open) return;
      executing = true;
      close();
      try { await entry.run(); }
      catch (error) { onError(error); }
      finally { executing = false; }
    }
    function render() {
      results = search(entries, input.value);
      list.replaceChildren();
      results.forEach((entry, index) => {
        const row = document.createElement('button');
        row.type = 'button'; row.className = 'action-search-result'; row.id = `action-search-result-${index}`;
        row.tabIndex = -1; row.setAttribute('role', 'option');
        const icon = document.createElement('span'); icon.className = 'ui-icon';
        icon.dataset.icon = entry.icon || 'search'; icon.setAttribute('aria-hidden', 'true');
        const text = document.createElement('span'); text.className = 'action-search-result-text';
        const title = document.createElement('strong'); title.textContent = entry.title;
        const detail = document.createElement('span'); detail.textContent = entry.detail || '';
        text.append(title, detail);
        const kind = document.createElement('span'); kind.className = 'action-search-kind'; kind.textContent = t(`actions.kind.${entry.kind || 'action'}`);
        row.append(icon, text, kind); row.title = [entry.title, entry.detail].filter(Boolean).join(' — ');
        row.addEventListener('pointermove', () => select(index, false));
        row.addEventListener('mousedown', event => event.preventDefault());
        row.addEventListener('click', () => { void activate(index); });
        list.append(row);
      });
      status.textContent = results.length ? t('actions.results', results.length) : t('actions.empty');
      list.scrollTop = 0;
      select(0, false);
    }
    function refresh() {
      if (!dialog.open) return;
      entries = indexEntries(getEntries()); render();
    }
    function open() {
      if (dialog.open) { input.focus(); return; }
      if (executing || isBlocked() || document.querySelector('dialog[open], .modal-overlay:not(.hidden)')) return;
      opener = document.activeElement;
      document.querySelectorAll('.dropdown-menu.show').forEach(menu => menu.classList.remove('show'));
      document.querySelectorAll('.menu-item-dropdown.active').forEach(menu => menu.classList.remove('active'));
      input.value = ''; entries = indexEntries(getEntries()); render();
      dialog.showModal(); input.focus();
    }
    function shortcut(event) {
      if (event.isComposing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      if (!dialog.open && (isBlocked() || document.querySelector('dialog[open], .modal-overlay:not(.hidden)'))) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (!event.repeat) open();
    }
    function keyboard(event) {
      if (event.isComposing || (event.ctrlKey || event.metaKey || event.altKey)) return;
      if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) && event.target === input) {
        // Home/End keep their ordinary text-editing behavior for a typed query.
        if (['Home', 'End'].includes(event.key) && input.value) return;
        event.preventDefault(); event.stopPropagation();
        select(event.key === 'Home' ? 0 : event.key === 'End' ? results.length - 1
          : selected + (event.key === 'ArrowUp' ? -1 : 1));
      } else if (event.key === 'Enter' && event.target === input) {
        event.preventDefault(); event.stopPropagation(); if (!event.repeat) void activate(selected);
      }
    }
    const onClose = () => {
      if (dialog.open) return;
      input.removeAttribute('aria-activedescendant');
      // Native close restores focus synchronously. Avoid stealing it from the
      // editor or other action opened immediately after an entry was chosen.
      if ((document.activeElement === document.body || dialog.contains(document.activeElement)) && opener?.isConnected) opener.focus({ preventScroll: true });
      entries = []; results = []; selected = -1;
    };
    const backdrop = event => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close(); } };
    document.addEventListener('keydown', shortcut, true);
    dialog.addEventListener('keydown', keyboard);
    dialog.addEventListener('click', backdrop);
    dialog.addEventListener('close', onClose);
    input.addEventListener('input', refresh);
    trigger?.addEventListener('click', open);
    closeButton.addEventListener('click', close);
    return { open, close, refresh, get active() { return dialog.open; } };
  }
  globalThis.OpenCabinetActionSearch = { create, normalize, indexEntries, search };
})();
