document.addEventListener('DOMContentLoaded', function initUx() {
  const root = document.documentElement;
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const themeToggle = document.getElementById('themeToggle');
  const palette = document.getElementById('commandDialog');
  const shortcuts = document.getElementById('shortcutDialog');
  const search = document.getElementById('commandSearch');
  const results = document.getElementById('commandResults');
  const status = document.getElementById('commandStatus');
  const singleKeys = document.getElementById('singleKeyShortcuts');
  const views = Array.from(document.querySelectorAll('.tab-btn'), (tab, index) => ({
    label: tab.textContent.replace(/^\+\s*/, ''),
    key: String(index + 1),
    run() {
      switchTab(tab.dataset.tab);
      tab.focus();
    },
  }));
  const actions = [
    { label: 'Toggle light/dark theme', run: toggleTheme },
    { label: 'Export journal JSON', run: exportData },
    { label: 'Open keyboard shortcuts', key: '?', run: () => open(shortcuts) },
  ];
  let followsSystem = true;
  let dialog;
  let opener;
  let commands = [];
  let matches = [];
  let active = -1;
  let journalUnavailable = false;

  try { followsSystem = !['light', 'dark'].includes(localStorage.getItem('dfe_theme')); } catch {}
  themeToggle.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
  themeToggle.addEventListener('click', toggleTheme);
  systemTheme.addEventListener('change', event => {
    if (followsSystem) setTheme(event.matches ? 'dark' : 'light');
  });

  function setTheme(theme) {
    root.dataset.theme = theme;
    themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
    if (currentView === 'analytics' && calibrationChart) renderAnalytics();
  }

  function toggleTheme() {
    const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    followsSystem = false;
    try { localStorage.setItem('dfe_theme', theme); } catch {}
    setTheme(theme);
  }

  const searchButton = document.getElementById('openCommands');
  const shortcutButton = document.getElementById('openShortcuts');
  const hideHints = matchMedia('(width < 768px), (hover: none), (pointer: coarse)');
  function updateShortcutHints() {
    if (hideHints.matches) {
      searchButton.removeAttribute('title');
      searchButton.removeAttribute('aria-keyshortcuts');
      shortcutButton.removeAttribute('aria-keyshortcuts');
    } else {
      searchButton.title = 'Search (Ctrl+K or Cmd+K)';
      searchButton.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
      shortcutButton.setAttribute('aria-keyshortcuts', '?');
    }
  }
  updateShortcutHints();
  hideHints.addEventListener('change', updateShortcutHints);
  searchButton.addEventListener('click', () => open(palette));
  shortcutButton.addEventListener('click', () => open(shortcuts));
  try { singleKeys.checked = localStorage.getItem('dfe_single_keys') !== 'off'; } catch {}
  singleKeys.addEventListener('change', () => {
    try { localStorage.setItem('dfe_single_keys', singleKeys.checked ? 'on' : 'off'); } catch {}
  });
  const shortcutList = document.getElementById('shortcutList');
  for (const [key, label] of [
    ['Ctrl K / ⌘K', 'Open command palette'],
    ['?', 'Open keyboard shortcuts'],
    ...views.map(view => [view.key, 'Go to ' + view.label]),
    ['↑ / ↓', 'Select a command'],
    ['Enter', 'Run the selected command'],
    ['Esc', 'Close the dialog'],
  ]) {
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.append(keycap(key));
    description.textContent = label;
    shortcutList.append(term, description);
  }

  function keycap(key) {
    const element = document.createElement('kbd');
    element.textContent = key;
    return element;
  }

  function open(nextDialog) {
    if (dialog === nextDialog) return;
    if (dialog) dialog.close();
    else opener = document.activeElement;
    hideAllTooltips();
    dialog = nextDialog;
    if (dialog === palette) {
      journalUnavailable = false;
      let entries = [];
      try { entries = getAllEntries(); } catch { journalUnavailable = true; }
      commands = [...views, ...actions, ...entries.map(entry => ({
        label: entry.title,
        detail: entry.claim,
        run() {
          switchTab('entries');
          showDetail(entry.id);
        },
      }))];
      search.value = '';
      filterCommands();
    }
    dialog.showModal();
  }

  function close() {
    dialog.close();
    dialog = null;
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }

  for (const modal of [palette, shortcuts]) {
    modal.querySelector('[data-close-dialog]').addEventListener('click', close);
    modal.addEventListener('cancel', event => {
      event.preventDefault();
      close();
    });
  }

  function normalize(text) {
    return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  }

  function score(word, text) {
    if (text.startsWith(word)) return 0;
    if (text.includes(word)) return 1;
    let end = -1;
    for (const letter of word) {
      end = text.indexOf(letter, end + 1);
      if (end === -1) return Infinity;
    }
    return 2;
  }

  function filterCommands() {
    const words = normalize(search.value).split(/\s+/).filter(Boolean);
    matches = commands.map(command => {
      const label = normalize(command.label);
      const detail = normalize(command.detail || '');
      const rank = words.reduce((total, word) => total + Math.min(score(word, label), 3 + score(word, detail)), 0);
      return { command, rank };
    }).filter(match => Number.isFinite(match.rank)).sort((a, b) => a.rank - b.rank).map(match => match.command);
    results.replaceChildren(...matches.map((command, index) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      item.id = 'command-' + index;
      item.dataset.index = index;
      item.setAttribute('role', 'option');
      label.textContent = command.label;
      item.append(label);
      if (command.key) item.append(keycap(command.key));
      return item;
    }));
    status.textContent = [
      matches.length ? '' : 'No matching commands.',
      journalUnavailable ? 'Saved decisions are unavailable. Check My Decisions to recover your journal.' : '',
    ].filter(Boolean).join(' ');
    results.hidden = !matches.length;
    search.setAttribute('aria-expanded', String(Boolean(matches.length)));
    select(matches.length ? 0 : -1);
    results.scrollTop = 0;
  }

  function select(index) {
    active = index;
    for (const [i, item] of Array.from(results.children).entries()) {
      item.setAttribute('aria-selected', String(i === index));
    }
    if (index < 0) {
      search.removeAttribute('aria-activedescendant');
      return;
    }
    const item = results.children[index];
    search.setAttribute('aria-activedescendant', item.id);
    if (dialog?.open) item.scrollIntoView({ block: 'nearest' });
  }

  function run(index) {
    if (!matches[index]) return;
    close();
    matches[index].run();
  }

  search.addEventListener('input', filterCommands);
  results.addEventListener('click', event => {
    const item = event.target.closest('[data-index]');
    if (item) run(Number(item.dataset.index));
  });
  search.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      run(active);
    } else if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      select((active + offset + matches.length) % matches.length);
    }
  });

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      open(palette);
      return;
    }
    if (dialog) {
      if (event.key === 'Tab') {
        event.preventDefault();
        const stops = Array.from(dialog.querySelectorAll('button, input'));
        const current = stops.indexOf(document.activeElement);
        const offset = event.shiftKey ? -1 : 1;
        stops[(current + offset + stops.length) % stops.length].focus();
      }
      return;
    }
    if (!singleKeys.checked || event.ctrlKey || event.metaKey || event.altKey || event.target.isContentEditable ||
        event.target.closest('input, textarea, select')) return;
    if (event.key === '?') {
      event.preventDefault();
      open(shortcuts);
    } else {
      const view = views.find(item => item.key === event.key);
      if (view) {
        event.preventDefault();
        view.run();
      }
    }
  });
});
