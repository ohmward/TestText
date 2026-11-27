// MD Tab Editor
// Splits a markdown document into tabs on each top-level (H1) heading,
// lets you edit each tab as raw text or as a formatted (contentEditable) view,
// and saves the whole document back down as a single .md file.

let tabs = []; // { id, title, content, mode: 'formatted' | 'text', dirty }
let activeTabId = null;
let currentFileName = null;
let currentFileHandle = null; // FileSystemFileHandle, when available — lets Save write back in place
let frontMatter = ''; // YAML front matter, held verbatim and never round-tripped

const turndownService = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
});

// Tables, strikethrough and task lists have no rules in core Turndown — without
// this plugin they are silently flattened into loose text on the way back to
// Markdown.
if (window.turndownPluginGfm) {
  turndownService.use(window.turndownPluginGfm.gfm);
}

// The GFM plugin emits single-tilde strikethrough (~x~), which Obsidian and
// strict GFM don't recognise. Force the two-tilde form.
turndownService.addRule('strikethrough', {
  filter: ['del', 's', 'strike'],
  replacement: (content) => '~~' + content + '~~',
});

// Turndown escapes square brackets, which breaks Obsidian-style [[wiki links]].
function unescapeWikiLinks(md) {
  return md.replace(/\\\[\\\[/g, '[[').replace(/\\\]\\\]/g, ']]');
}

// Front matter is YAML, not Markdown — passing it through the renderer turns it
// into a horizontal rule and a bogus heading. Keep it aside verbatim instead.
function extractFrontMatter(md) {
  const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/.exec(md || '');
  if (!m) return { frontMatter: '', body: md || '' };
  return { frontMatter: m[0], body: (md || '').slice(m[0].length) };
}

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
      dirty: false,
    });
  }
  for (const s of sections) {
    result.push({
      id: uid(),
      title: s.title || 'Untitled',
      content: s.lines.join('\n'),
      mode: 'formatted',
      dirty: false,
    });
  }
  if (result.length === 0) {
    result.push({
      id: uid(),
      title: 'Untitled',
      content: md && md.trim() ? md : '# Untitled\n\nStart writing...\n',
      mode: 'formatted',
      dirty: false,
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
      tab.dirty = true;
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
    // The textarea holds the Markdown source itself — nothing to convert.
    tab.content = surface.value;
  } else if (tab.dirty) {
    // Only convert back from HTML if this tab was actually edited in the
    // formatted view. An untouched tab keeps its original source byte for
    // byte, so open-then-save can never mangle anything.
    tab.content = unescapeWikiLinks(turndownService.turndown(surface.innerHTML));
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
  frontMatter = '';
  tabs = [
    {
      id: uid(),
      title: 'Untitled',
      content: '# Untitled\n\nStart writing...\n',
      mode: 'formatted',
      dirty: false,
    },
  ];
  activeTabId = tabs[0].id;
  currentFileName = 'untitled.md';
  currentFileHandle = null;
  render();
}

function loadMarkdown(text) {
  const extracted = extractFrontMatter(text);
  frontMatter = extracted.frontMatter;
  tabs = splitIntoTabs(extracted.body);
  activeTabId = tabs[0].id;
}

function openFile(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    loadMarkdown(e.target.result);
    currentFileName = file.name;
    currentFileHandle = null; // plain <input> gives a File, not a writable handle
    render();
  };
  reader.readAsText(file);
}

async function openFileHandle(handle) {
  const file = await handle.getFile();
  loadMarkdown(await file.text());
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
  const body = tabs.map((t) => t.content.replace(/\n+$/, '')).join('\n\n') + '\n';
  const combined = frontMatter ? frontMatter.replace(/\s*$/, '\n') + '\n' + body : body;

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
  tab.dirty = true;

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
