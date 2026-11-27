import { app, type BrowserWindow } from 'electron';

/**
 * Automatic updates. Updates download in the background; the app shows a
 * small "Restart to update" banner when one is ready, and a "What's new"
 * dialog after it has been installed. Nothing is installed without the
 * person choosing to restart (or quitting the app normally).
 */

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'none'; manual: boolean }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string; notes: string | null }
  | { kind: 'error'; message: string; manual: boolean }
  | { kind: 'unsupported' };

type Updater = typeof import('electron-updater').autoUpdater;

let updater: Updater | null = null;
let state: UpdateState = { kind: 'idle' };
let manual = false;
let getWin: () => BrowserWindow | null = () => null;

const SIX_HOURS = 6 * 60 * 60 * 1000;

function send(next: UpdateState) {
  state = next;
  getWin()?.webContents.send('update:state', state);
}

/** Release notes come as plain text or HTML (GitHub); keep them readable as plain text. */
function notesText(notes: unknown): string | null {
  const raw = Array.isArray(notes) ? notes.map((n: { note?: string }) => n.note ?? '').join('\n\n') : typeof notes === 'string' ? notes : '';
  const text = raw.replace(/<li>/gi, '- ').replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  return text || null;
}

export async function setupUpdates(win: () => BrowserWindow | null) {
  getWin = win;
  if (!app.isPackaged) { state = { kind: 'unsupported' }; return; }
  try {
    updater = (await import('electron-updater')).autoUpdater;
  } catch {
    state = { kind: 'unsupported' };
    return;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => { if (manual) send({ kind: 'checking' }); });
  updater.on('update-not-available', () => { send({ kind: 'none', manual }); manual = false; });
  updater.on('update-available', (info) => send({ kind: 'downloading', version: info.version, percent: 0 }));
  updater.on('download-progress', (p) => {
    if (state.kind === 'downloading') send({ ...state, percent: Math.round(p.percent) });
  });
  updater.on('update-downloaded', (info) => { send({ kind: 'ready', version: info.version, notes: notesText(info.releaseNotes) }); manual = false; });
  updater.on('error', (e) => {
    // Background checks fail quietly (offline, no releases yet); manual checks say why.
    send({ kind: 'error', message: e?.message ?? 'Could not check for updates', manual });
    manual = false;
  });
  void check(false);
  setInterval(() => { if (state.kind !== 'ready' && state.kind !== 'downloading') void check(false); }, SIX_HOURS);
}

export async function check(isManual: boolean) {
  if (!updater) {
    if (isManual) send({ kind: 'unsupported' });
    return;
  }
  if (state.kind === 'ready') { send(state); return; }
  manual = isManual;
  try { await updater.checkForUpdates(); } catch { /* reported through the error event */ }
}

export function installNow() {
  if (state.kind === 'ready') updater?.quitAndInstall(false, true);
}

export const currentUpdateState = () => state;
