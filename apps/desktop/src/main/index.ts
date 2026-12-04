import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, shell, type MenuItemConstructorOptions } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, watch, type FSWatcher } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { type ClaudeStatus, claudeStatus, runAgent, runUpdateAgent } from '@gantt/agent';
import { spawn } from 'node:child_process';
import { SAMPLE_COMPANY, SAMPLE_PLAN, newSpaceText, parse, teamIdFor } from '@gantt/core';
import {
  addRecent, getHistory, getSettings, recordRevision, setBaseline, updateSettings, writeAtomic,
} from './store';
import windowIcon from '../../build/icon.png?asset';
import { check as checkForUpdates, currentUpdateState, installNow, setupUpdates } from './updates';

const isMac = process.platform === 'darwin';
// Lets tests and multiple profiles use a separate data folder.
if (process.env.ROADMAP_USER_DATA) app.setPath('userData', process.env.ROADMAP_USER_DATA);
let win: BrowserWindow | null = null;
let pendingOpen: string | null = null;

// ── Files ──────────────────────────────────────────────────────────────────

interface PlanFile { path: string; name: string; text: string }

function readPlan(path: string): PlanFile {
  const text = readFileSync(path, 'utf8');
  addRecent(path);
  if (getHistory(path).length === 0) recordRevision(path, text, { author: 'you', source: 'file', message: 'First version' });
  return { path, name: basename(path), text };
}

const PLAN_FILE = /\.(roadmap|plan(space)?|gantt(space)?)$/i;
const watchers: FSWatcher[] = [];
/** What the app itself last wrote (or read) per file, so its own saves aren't reported as outside changes. */
const lastWritten = new Map<string, string>();
const watchTimers = new Map<string, NodeJS.Timeout>();

function watchFiles(paths: string[]) {
  for (const w of watchers.splice(0)) w.close();
  // Watch folders: editors and git often replace a file rather than writing it in place.
  const byDir = new Map<string, Set<string>>();
  for (const p of paths) byDir.set(dirname(p), (byDir.get(dirname(p)) ?? new Set()).add(basename(p)));
  for (const [dir, names] of byDir) {
    try {
      watchers.push(watch(dir, (_ev, name) => {
        const targets = name ? (names.has(name) ? [name] : []) : [...names];
        for (const n of targets) {
          const path = join(dir, n);
          clearTimeout(watchTimers.get(path));
          watchTimers.set(path, setTimeout(() => {
            if (!existsSync(path)) return;
            const text = readFileSync(path, 'utf8');
            if (text === lastWritten.get(path)) return;
            lastWritten.set(path, text);
            recordRevision(path, text, { author: 'you', source: 'file', message: 'Changed outside the app' });
            win?.webContents.send('file:changed', { path, name: basename(path), text });
          }, 150));
        }
      }));
    } catch { /* folder gone or not watchable */ }
  }
}

/** Reads a plan listed in a company view (without making it the "last opened" file). */
function readLinked(fromPath: string, ref: string): PlanFile {
  const path = isAbsolute(ref) ? ref : resolve(dirname(fromPath), ref);
  if (!existsSync(path)) throw new Error(`${ref} was not found next to ${basename(fromPath)}`);
  const text = readFileSync(path, 'utf8');
  if (getHistory(path).length === 0) recordRevision(path, text, { author: 'you', source: 'file', message: 'First version' });
  lastWritten.set(path, text);
  return { path, name: basename(path), text };
}

const relPath = (from: string, to: string) => {
  const r = relative(dirname(from), to);
  return sep === '\\' ? r.replace(/\\/g, '/') : r;
};

async function pickPlanFiles(defaultDir?: string): Promise<string[]> {
  const r = await dialog.showOpenDialog(win!, {
    title: 'Choose team plans', buttonLabel: 'Choose', defaultPath: defaultDir,
    properties: ['openFile', 'multiSelections'], filters: [{ name: 'Plans', extensions: ['roadmap', 'plan', 'gantt'] }],
  });
  return r.canceled ? [] : r.filePaths;
}

const planTitle = (path: string) => { try { return parse(readFileSync(path, 'utf8')).title; } catch { return undefined; } };

function sendOpen(path: string) {
  try {
    const f = readPlan(path);
    lastWritten.set(f.path, f.text);
    win?.webContents.send('command', { kind: 'open', file: f });
    win?.show();
  } catch (e) {
    dialog.showErrorBox('Could not open the plan', (e as Error).message);
  }
}

async function showOpenDialog(): Promise<PlanFile | null> {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Plans and company views', extensions: ['roadmap', 'planspace', 'plan', 'gantt', 'ganttspace'] }, { name: 'All files', extensions: ['*'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const f = readPlan(r.filePaths[0]);
  lastWritten.set(f.path, f.text);
  return f;
}

// ── IPC (the desktop implementation of the UI's Platform) ───────────────────

let agentAbort: AbortController | null = null;

function registerIpc() {
  ipcMain.handle('file:open', () => showOpenDialog());
  ipcMain.handle('file:read', (_e, path: string) => { const f = readPlan(path); lastWritten.set(f.path, f.text); return f; });
  ipcMain.handle('file:peek', (_e, path: string) => readFileSync(path, 'utf8'));
  ipcMain.handle('file:readLinked', (_e, from: string, ref: string) => readLinked(from, ref));
  ipcMain.handle('file:pickPlans', async (_e, spacePath: string) =>
    (await pickPlanFiles(dirname(spacePath))).map((p) => ({ path: relPath(spacePath, p), name: basename(p), title: planTitle(p) })));
  ipcMain.handle('file:createSpace', async () => {
    const plans = await pickPlanFiles();
    if (!plans.length) return null;
    const r = await dialog.showSaveDialog(win!, {
      title: 'Save the company view', defaultPath: join(dirname(plans[0]!), 'company.planspace'),
      filters: [{ name: 'Company view', extensions: ['planspace'] }],
    });
    if (r.canceled || !r.filePath) return null;
    const path = extname(r.filePath) ? r.filePath : `${r.filePath}.planspace`;
    const taken: string[] = [];
    const teams = plans.map((p) => {
      const id = teamIdFor(basename(p), taken);
      taken.push(id);
      return { id, path: relPath(path, p), name: planTitle(p) };
    });
    const text = newSpaceText('Company roadmap', teams);
    lastWritten.set(path, text);
    writeAtomic(path, text);
    recordRevision(path, text, { author: 'you', source: 'new', message: 'Created the company view' });
    addRecent(path);
    return { path, name: basename(path), text };
  });
  ipcMain.handle('file:create', async (_e, suggested: string, text: string) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('documents'), suggested), filters: [{ name: 'Plans', extensions: ['roadmap'] }] });
    if (r.canceled || !r.filePath) return null;
    const path = extname(r.filePath) ? r.filePath : `${r.filePath}.roadmap`;
    lastWritten.set(path, text);
    writeAtomic(path, text);
    recordRevision(path, text, { author: 'you', source: 'new', message: 'Created the plan' });
    addRecent(path);
    return { path, name: basename(path), text };
  });
  ipcMain.handle('file:save', (_e, path: string, text: string, meta: { author: 'you' | 'claude'; source: string; message: string }) => {
    lastWritten.set(path, text);
    writeAtomic(path, text);
    recordRevision(path, text, meta);
  });
  ipcMain.handle('file:recent', () => getSettings().recent.filter((p) => existsSync(p)).map((p) => ({ path: p, name: basename(p) })));
  ipcMain.handle('file:restore', () => {
    if (pendingOpen) { const p = pendingOpen; pendingOpen = null; return readPlan(p); }
    const last = getSettings().lastOpen;
    if (last && existsSync(last)) { const f = readPlan(last); lastWritten.set(f.path, f.text); return f; }
    return null;
  });
  ipcMain.on('file:watch', (_e, paths: string | string[] | null) => watchFiles(paths === null ? [] : Array.isArray(paths) ? paths : [paths]));

  ipcMain.handle('history:list', (_e, path: string) => getHistory(path));
  ipcMain.handle('history:baseline', (_e, path: string, id: string, name: string | null) => setBaseline(path, id, name));

  ipcMain.handle('asset:resolve', (_e, planPath: string, ref: string) => {
    if (/^(data:|https?:)/.test(ref)) return ref;
    const p = isAbsolute(ref) ? ref : resolve(dirname(planPath), ref);
    if (!existsSync(p) || statSync(p).size > 5_000_000) return null;
    const mime = ({ '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' } as Record<string, string>)[extname(p).toLowerCase()] ?? 'application/octet-stream';
    return `data:${mime};base64,${readFileSync(p).toString('base64')}`;
  });
  ipcMain.handle('asset:pickLogo', async (_e, planPath: string) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['svg', 'png', 'jpg', 'jpeg', 'webp'] }] });
    const src = r.filePaths[0];
    if (r.canceled || !src) return null;
    if (!planPath) {
      const mime = extname(src).toLowerCase() === '.svg' ? 'image/svg+xml' : `image/${extname(src).slice(1).replace('jpg', 'jpeg')}`;
      return `data:${mime};base64,${readFileSync(src).toString('base64')}`;
    }
    // Keep the logo next to the plan so the folder can be shared as a whole.
    const dest = join(dirname(planPath), basename(src));
    if (resolve(src) !== resolve(dest)) copyFileSync(src, dest);
    return basename(src);
  });

  // A person's photo for the Team page: copied into a photos folder next to the plan, named after the person.
  ipcMain.handle('asset:pickPhoto', async (_e, planPath: string, personId: string) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
    const src = r.filePaths[0];
    if (r.canceled || !src) return null;
    const ext = extname(src).toLowerCase();
    if (!planPath) return `data:image/${ext.slice(1).replace('jpg', 'jpeg')};base64,${readFileSync(src).toString('base64')}`;
    const folder = join(dirname(planPath), 'photos');
    mkdirSync(folder, { recursive: true });
    const name = `${personId.replace(/[^a-z0-9-]/gi, '') || 'person'}${ext}`;
    const dest = join(folder, name);
    if (resolve(src) !== resolve(dest)) copyFileSync(src, dest);
    return `photos/${name}`;
  });

  ipcMain.handle('agent:update', async (e, req: { text: string; draft: Parameters<typeof runUpdateAgent>[0]['draft']; entries: Parameters<typeof runUpdateAgent>[0]['entries']; instruction: string }) => {
    const status = await refreshClaude();
    if (status.state !== 'ready') return { ok: false, summary: '', error: status.state === 'missing' ? 'Claude Code isn’t installed on this computer.' : 'Claude Code isn’t signed in.' };
    agentAbort?.abort();
    agentAbort = new AbortController();
    const res = await runUpdateAgent({
      claudePath: status.path, text: req.text, draft: req.draft, entries: req.entries, instruction: req.instruction, signal: agentAbort.signal,
      onProgress: (m) => e.sender.send('agent:progress', m),
    });
    agentAbort = null;
    return res;
  });

  ipcMain.handle('agent:run', async (e, req: { path: string; text: string; instruction: string; focus?: object; mode: 'edit' | 'options'; me?: string }) => {
    const status = await refreshClaude();
    if (status.state !== 'ready') return { ok: false, summary: '', error: status.state === 'missing' ? 'Claude Code isn’t installed on this computer.' : 'Claude Code isn’t signed in.' };
    agentAbort?.abort();
    agentAbort = new AbortController();
    const res = await runAgent({
      claudePath: status.path, text: req.text, instruction: req.instruction, focus: req.focus, mode: req.mode, me: req.me, signal: agentAbort.signal,
      readApps: getSettings().claudeReadApps ?? false,
      onProgress: (m) => e.sender.send('agent:progress', m),
    });
    agentAbort = null;
    return res;
  });
  ipcMain.on('agent:cancel', () => agentAbort?.abort());

  ipcMain.handle('export:save', async (_e, name: string, kind: string, data: string | Uint8Array) => {
    const filters = { svg: ['svg'], png: ['png'], html: ['html'], js: ['js'], plan: ['roadmap'] }[kind] ?? ['*'];
    const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('documents'), name), filters: [{ name: kind.toUpperCase(), extensions: filters }] });
    if (r.canceled || !r.filePath) return false;
    writeAtomic(r.filePath, typeof data === 'string' ? data : Buffer.from(data));
    shell.showItemInFolder(r.filePath);
    return true;
  });
  // The viewer for HTML and embed exports comes from the renderer build (viewerPlugin), so it always matches the app:
  // in development the dev server builds it from the current source; a built app carries it in out/renderer.
  ipcMain.handle('export:viewer', async () => {
    const dev = process.env.ELECTRON_RENDERER_URL;
    if (dev) {
      const res = await fetch(new URL('/viewer.js', dev));
      if (!res.ok) throw new Error(`The viewer for HTML exports could not be built: ${await res.text()}`);
      return res.text();
    }
    const built = join(__dirname, '../renderer/viewer.js');
    if (!existsSync(built)) throw new Error('The viewer for HTML exports is missing from this build. Run: pnpm --filter @gantt/desktop build');
    return readFileSync(built, 'utf8');
  });

  ipcMain.handle('settings:get', async () => { if (!claude) await refreshClaude(); return publicSettings(); });
  ipcMain.handle('settings:set', (_e, patch: Record<string, unknown>) => {
    const { recent: _r, lastOpen: _l, lastSeenVersion: _v, ...safe } = patch as Record<string, unknown>;
    updateSettings(safe);
    if (safe.theme) nativeTheme.themeSource = safe.theme as 'system' | 'light' | 'dark';
    return publicSettings();
  });
  ipcMain.handle('claude:check', async () => { await refreshClaude(); return publicSettings(); });
  ipcMain.handle('claude:signIn', async () => {
    const status = await refreshClaude();
    if (status.state === 'missing') return;
    openTerminal(status.path, ['auth', 'login']);
  });
  ipcMain.on('window:fullscreen', (_e, on: boolean) => win?.setFullScreen(on));

  ipcMain.handle('app:info', () => ({ version: app.getVersion(), previousVersion: getSettings().lastSeenVersion ?? null }));
  ipcMain.on('app:seen', (_e, version: string) => updateSettings({ lastSeenVersion: version }));
  ipcMain.handle('update:state', () => currentUpdateState());
  ipcMain.on('update:check', () => void checkForUpdates(true));
  ipcMain.on('update:install', () => installNow());
}

// Claude works through Claude Code on this computer, with the person's own sign-in. Checked at launch and on request.
let claude: ClaudeStatus | null = null;
let claudeCheck: Promise<ClaudeStatus> | null = null;
function refreshClaude(): Promise<ClaudeStatus> {
  claudeCheck ??= claudeStatus().then((s) => { claude = s; return s; }).finally(() => { claudeCheck = null; });
  return claudeCheck;
}

function claudeConnection() {
  if (!claude || claude.state === 'missing') return { state: 'missing' as const };
  return claude.state === 'ready' ? { state: 'ready' as const, email: claude.email } : { state: 'signed-out' as const };
}

/** Runs a command in a terminal window the person can see and type into (sign-in asks questions). */
function openTerminal(file: string, args: string[]) {
  const line = [file, ...args].map((a) => (/[^\w@%+=:,./-]/.test(a) ? `'${a.replace(/'/g, `'\\''`)}'` : a)).join(' ');
  if (isMac) {
    spawn('osascript', ['-e', `tell application "Terminal" to do script "${line.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`, '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', 'cmd.exe', '/k', `"${file}" ${args.join(' ')}`], { detached: true, stdio: 'ignore', shell: false }).unref();
  } else {
    spawn('x-terminal-emulator', ['-e', line], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  }
}

function publicSettings() {
  const s = getSettings();
  return { theme: s.theme, brand: s.brand, logo: s.logo ?? null, claudeApply: s.claudeApply ?? 'preview', claudeReadApps: s.claudeReadApps ?? false, yourName: s.yourName ?? '', readOnly: s.readOnly ?? true, claude: claudeConnection() };
}

// ── Window & menu ──────────────────────────────────────────────────────────

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 720, minHeight: 480, show: false,
    title: 'Roadmap',
    // Windows and Linux show it in the title bar and taskbar; on a Mac the app bundle's icon is used.
    ...(isMac ? {} : { icon: windowIcon }),
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111113' : '#FFFFFF',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true },
  });
  win.once('ready-to-show', () => win?.show());
  // Links open in the browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(join(__dirname, '../renderer/index.html'));
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  const send = (cmd: object) => win?.webContents.send('command', cmd);
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about' as const },
        { label: 'Check for Updates…', click: () => void checkForUpdates(true) },
        { type: 'separator' as const },
        { role: 'services' as const },
        { type: 'separator' as const },
        { role: 'hide' as const }, { role: 'hideOthers' as const }, { role: 'unhide' as const },
        { type: 'separator' as const },
        { role: 'quit' as const },
      ],
    }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Plan…', accelerator: 'CmdOrCtrl+N', click: () => send({ kind: 'new' }) },
        { label: 'New Company View…', accelerator: 'CmdOrCtrl+Shift+N', click: () => send({ kind: 'new-space' }) },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: async () => { const f = await showOpenDialog(); if (f) send({ kind: 'open', file: f }); } },
        {
          label: 'Open Example Plan', click: async () => {
            const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('documents'), 'example-inc.roadmap'), message: 'Save the example plan where you like' });
            if (r.canceled || !r.filePath) return;
            writeAtomic(r.filePath, SAMPLE_PLAN);
            sendOpen(r.filePath);
          },
        },
        {
          label: 'Open Example Company View', click: async () => {
            const r = await dialog.showOpenDialog(win!, {
              title: 'Choose a folder for the example company', buttonLabel: 'Save here',
              defaultPath: app.getPath('documents'), properties: ['openDirectory', 'createDirectory'],
            });
            const dir = r.filePaths[0];
            if (r.canceled || !dir) return;
            for (const [name, text] of Object.entries(SAMPLE_COMPANY)) {
              const p = join(dir, name);
              if (!existsSync(p)) writeAtomic(p, text);
            }
            sendOpen(join(dir, 'company.planspace'));
          },
        },
        { type: 'separator' },
        { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: () => send({ kind: 'export' }) },
        { label: 'Present', accelerator: 'CmdOrCtrl+Enter', click: () => send({ kind: 'present' }) },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      // Undo and redo go to the app: it undoes the last change to the plan, or the text in a field being typed in.
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => send({ kind: 'undo' }) },
        { label: 'Redo', accelerator: isMac ? 'Shift+Cmd+Z' : 'Ctrl+Y', click: () => send({ kind: 'redo' }) },
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: "What's New", click: () => send({ kind: 'whats-new' }) },
        ...(isMac ? [] : [{ label: 'Check for Updates…', click: () => void checkForUpdates(true) }]),
        { type: 'separator' },
        { label: 'The .roadmap file format', click: () => shell.openExternal('https://github.com/REPLACE_ME/roadmap/blob/main/docs/format.md') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ── App lifecycle ──────────────────────────────────────────────────────────

// Double-clicking a .roadmap file: macOS sends open-file; Windows/Linux pass it in argv.
app.on('open-file', (e, path) => {
  e.preventDefault();
  if (win) sendOpen(path); else pendingOpen = path;
});
const argFile = process.argv.slice(1).find((a) => PLAN_FILE.test(a) && existsSync(a));
if (argFile) pendingOpen = argFile;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const f = argv.find((a) => PLAN_FILE.test(a) && existsSync(a));
    if (f) sendOpen(f);
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(async () => {
    // Running from source (pnpm dev) there is no app bundle, so the Dock would show Electron's icon.
    if (isMac && !app.isPackaged) app.dock?.setIcon(join(app.getAppPath(), 'build/icon-mac.png'));
    nativeTheme.themeSource = getSettings().theme;
    registerIpc();
    void refreshClaude();
    buildMenu();
    createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
    await setupUpdates(() => win);
  });
  app.on('window-all-closed', () => { if (!isMac) app.quit(); });
}

