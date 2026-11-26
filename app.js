// MD Tab Editor
// Splits a markdown document into tabs on each top-level (H1) heading,
// lets you edit each tab as raw text or as a formatted (contentEditable) view,
// and saves the whole document back down as a single .md file.

let tabs = []; // { id, title, content, mode: 'formatted' | 'text' }
let activeTabId = null;
let currentFileName = null;
let currentFileHandle = null; // FileSystemFileHandle, when available — lets Save write back in place

const turndownService = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
});

function uid() {
  return 'tab-' + Math.random().toString(36).slice(2, 9);
}

// --- Splitting a document into H1-delimited tabs ---------------------------

function splitIntoTabs(md) {
  const lines = (md || '').split('\n');
  const h1Re = /^#\s+(.+?)\s*$/;
  const sections = [];
  let preamble = [];
  let current = null;

  for (const line of lines) {
    const m = h1Re.exec(line);
    if (m) {
      if (current) sections.push(current);
      current = { title: m[1].trim(), lines: [line] };
    } else if (current) {
      current.lines.push(line);
    } else {
      preamble.push(line);
    }
  }
  if (current) sections.push(current);

  const result = [];
  if (preamble.some((l) => l.trim() !== '')) {
    result.push({
      id: uid(),
      title: 'Untitled',
      content: preamble.join('\n').replace(/^\n+/, ''),
      mode: 'formatted',
    });
  }
  for (const s of sections) {
    result.push({
      id: uid(),
      title: s.title || 'Untitled',
      content: s.lines.join('\n'),
      mode: 'formatted',
    });
  }
  if (result.length === 0) {
    result.push({
      id: uid(),
      title: 'Untitled',
      content: md && md.trim() ? md : '# Untitled\n\nStart writing...\n',
      mode: 'formatted',
    });
  }
  return result;
}

// --- Rendering ---------------------------------------------------------

function render() {
  renderTabBar();
  renderEditor();
  document.getElementById('emptyState').style.display = tabs.length ? 'none' : 'block';
  document.getElementById('toolbar').style.display = tabs.length ? 'flex' : 'none';
}

function renderTabBar() {
  const bar = document.getElementById('tabBar');
  bar.innerHTML = '';
  tabs.forEach((tab) => {
    const btn = document.createElement('button');
    btn.className = 'tab-btn' + (tab.id === activeTabId ? ' active' : '');
    btn.textContent = tab.title || 'Untitled';
    btn.addEventListener('click', () => switchActiveTab(tab.id));
    bar.appendChild(btn);
  });
}

function getActiveTab() {
  return tabs.find((t) => t.id === activeTabId);
}

function switchActiveTab(id) {
  if (id === activeTabId) return;
  activeTabId = id;
  render();
}

function renderEditor() {
  const main = document.getElementById('editorArea');
  main.querySelectorAll('.editor-surface').forEach((n) => n.remove());

  const tab = getActiveTab();
  if (!tab) return;

  if (tab.mode === 'text') {
    const ta = document.createElement('textarea');
    ta.className = 'editor-surface text-editor';
    ta.value = tab.content;
    ta.addEventListener('input', () => {
      tab.content = ta.value;
      updateTabTitleFromContent(tab);
      renderTabBar();
    });
    main.appendChild(ta);
    document.getElementById('modeToggle').textContent = 'View: Text';
  } else {
    const div = document.createElement('div');
    div.className = 'editor-surface formatted-editor';
    div.contentEditable = 'true';
    div.innerHTML = marked.parse(tab.content || '');
    div.addEventListener('input', () => {
      commitEditorToModel();
      renderTabBar();
    });
    main.appendChild(div);
    document.getElementById('modeToggle').textContent = 'View: Formatted';
  }
}

// --- Keeping the model in sync with whichever surface is on screen -----

function commitEditorToModel() {
  const tab = getActiveTab();
  if (!tab) return;
  const surface = document.querySelector('.editor-surface');
  if (!surface) return;

  if (tab.mode === 'text') {
    tab.content = surface.value;
  } else {
    tab.content = turndownService.turndown(surface.innerHTML);
  }
  updateTabTitleFromContent(tab);
}

function updateTabTitleFromContent(tab) {
  const m = /^#\s+(.+?)\s*$/m.exec(tab.content);
  if (m) tab.title = m[1].trim();
}

function toggleMode() {
  commitEditorToModel();
  const tab = getActiveTab();
  if (!tab) return;
  tab.mode = tab.mode === 'text' ? 'formatted' : 'text';
  renderEditor();
}

// --- File operations -----------------------------------------------------

function newDocument() {
  tabs = [
    {
      id: uid(),
      title: 'Untitled',
      content: '# Untitled\n\nStart writing...\n',
      mode: 'formatted',
    },
  ];
  activeTabId = tabs[0].id;
  currentFileName = 'untitled.md';
  render();
}

function openFile(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    tabs = splitIntoTabs(e.target.result);
    activeTabId = tabs[0].id;
    currentFileName = file.name;
    currentFileHandle = null; // plain <input> gives a File, not a writable handle
    render();
  };
  reader.readAsText(file);
}

async function openFileHandle(handle) {
  const file = await handle.getFile();
  tabs = splitIntoTabs(await file.text());
  activeTabId = tabs[0].id;
  currentFileName = file.name;
  currentFileHandle = handle;
  render();
}

async function pickAndOpenFile() {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } }],
      });
      await openFileHandle(handle);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return; // user cancelled the picker
      // otherwise fall through to the plain file input below
    }
  }
  document.getElementById('fileInput').click();
}

async function saveFile() {
  commitEditorToModel();
  const combined = tabs.map((t) => t.content.replace(/\n+$/, '')).join('\n\n') + '\n';

  // If we have a writable handle (opened via the file picker or launched
  // directly from a .md file), save back to that same file in place.
  if (currentFileHandle && currentFileHandle.createWritable) {
    try {
      const writable = await currentFileHandle.createWritable();
      await writable.write(combined);
      await writable.close();
      return;
    } catch (err) {
      // permission revoked / handle stale — fall back to a download below
    }
  }

  const blob = new Blob([combined], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = currentFileName || 'document.md';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// --- Toolbar ---------------------------------------------------------------

document.getElementById('toolbar').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const tab = getActiveTab();
  if (!tab || tab.mode !== 'formatted') return;

  const surface = document.querySelector('.formatted-editor');
  if (!surface) return;
  surface.focus();

  if (btn.dataset.cmd) {
    if (btn.dataset.cmd === 'insertLink') {
      const url = prompt('Link URL:', 'https://');
      if (url) document.execCommand('createLink', false, url);
    } else if (btn.dataset.cmd === 'formatCode') {
      const selected = window.getSelection().toString() || 'code';
      document.execCommand('insertHTML', false, '<code>' + selected + '</code>');
    } else if (btn.dataset.cmd === 'insertHR') {
      document.execCommand('insertHorizontalRule');
    } else {
      document.execCommand(btn.dataset.cmd);
    }
  } else if (btn.dataset.block) {
    document.execCommand('formatBlock', false, btn.dataset.block);
  }

  commitEditorToModel();
  renderTabBar();
});

document.getElementById('modeToggle').addEventListener('click', toggleMode);
document.getElementById('openBtn').addEventListener('click', pickAndOpenFile);
document.getElementById('fileInput').addEventListener('change', (e) => {
  if (e.target.files[0]) openFile(e.target.files[0]);
});
document.getElementById('newBtn').addEventListener('click', newDocument);
document.getElementById('saveBtn').addEventListener('click', saveFile);

// --- Launching directly from a .md file (installed PWA file handler) ---

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (launchParams) => {
    if (!launchParams.files || !launchParams.files.length) return;
    await openFileHandle(launchParams.files[0]);
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// --- Init --------------------------------------------------------------

render();
