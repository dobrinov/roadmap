import { app, shell, type BrowserWindow } from 'electron';
import { execFile } from 'node:child_process';

/**
 * Automatic updates. Updates download in the background; the app shows a
 * small "Restart to update" banner when one is ready, and a "What's new"
 * dialog after it has been installed. Nothing is installed without the
 * person choosing to restart (or quitting the app normally).
 *
 * A Mac app can only replace itself when it is signed with an Apple Developer ID. Until it is,
 * the Mac app only looks: when a newer version is out it says so, and Download opens the installer.
 */

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'none'; manual: boolean }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string; notes: string | null }
  /** A newer version to download and install by hand (a Mac app that isn't signed can't update itself). */
  | { kind: 'available'; version: string; notes: string | null; url: string }
  | { kind: 'error'; message: string; manual: boolean }
  | { kind: 'unsupported' };

type Updater = typeof import('electron-updater').autoUpdater;

let updater: Updater | null = null;
let state: UpdateState = { kind: 'idle' };
let manual = false;
let getWin: () => BrowserWindow | null = () => null;

const SIX_HOURS = 6 * 60 * 60 * 1000;
const RELEASES = 'https://github.com/dobrinov/roadmap/releases';
let byHand = false;

/** Whether this Mac app is signed with a Developer ID, which updating in place needs. */
function developerSigned(): Promise<boolean> {
  const bundle = app.getPath('exe').replace(/\/Contents\/MacOS\/[^/]+$/, '');
  return new Promise((resolve) => {
    execFile('codesign', ['-dv', '--verbose=2', bundle], (_err, _out, err) => resolve(/Authority=Developer ID Application/.test(String(err))));
  });
}

/** The Mac installer for a version, from the release's files. */
function installerUrl(version: string, files: Array<{ url: string }> | undefined): string {
  const dmg = files?.map((f) => f.url).find((u) => u.endsWith('.dmg')) ?? `Roadmap-${version}-mac.dmg`;
  return /^https?:/.test(dmg) ? dmg : `${RELEASES}/download/v${version}/${dmg}`;
}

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
    // electron-updater is CommonJS and defines autoUpdater as a getter, which a dynamic import
    // only exposes on the default export; reading the named export alone gave undefined.
    const mod = (await import('electron-updater')) as unknown as { autoUpdater?: Updater; default?: { autoUpdater?: Updater } };
    updater = mod.autoUpdater ?? mod.default?.autoUpdater ?? null;
    if (!updater) throw new Error('electron-updater did not load');
  } catch {
    state = { kind: 'unsupported' };
    return;
  }
  byHand = process.platform === 'darwin' && !(await developerSigned());
  updater.autoDownload = !byHand;
  updater.autoInstallOnAppQuit = !byHand;
  updater.on('checking-for-update', () => { if (manual) send({ kind: 'checking' }); });
  updater.on('update-not-available', () => { send({ kind: 'none', manual }); manual = false; });
  updater.on('update-available', (info) => {
    if (byHand) { send({ kind: 'available', version: info.version, notes: notesText(info.releaseNotes), url: installerUrl(info.version, info.files) }); manual = false; return; }
    send({ kind: 'downloading', version: info.version, percent: 0 });
  });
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
  if (state.kind === 'available' && !isManual) return;
  manual = isManual;
  try { await updater.checkForUpdates(); } catch { /* reported through the error event */ }
}

export function installNow() {
  if (state.kind === 'ready') updater?.quitAndInstall(false, true);
  else if (state.kind === 'available') void shell.openExternal(state.url);
}

export const currentUpdateState = () => state;
