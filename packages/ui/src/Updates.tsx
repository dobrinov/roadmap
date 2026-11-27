import { useEffect, useState } from 'react';
import type { AppInfo, Platform, UpdateState } from './platform';
import { type Release, WhatsNew, isNewer, parseChangelog, releasesBetween } from './WhatsNew';
import { Icon } from './icons';

/** Update notifications and "What's new". Lives beside the app, whatever screen is showing. */
export function Updates({ platform }: { platform: Platform }) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [state, setState] = useState<UpdateState>({ kind: 'idle' });
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ version: string; releases: Release[] } | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    platform.appInfo().then((i) => {
      if (!live) return;
      setInfo(i);
      // After an update: show what changed since the version they last saw, once.
      if (i.previousVersion && isNewer(i.version, i.previousVersion)) {
        const releases = releasesBetween(parseChangelog(i.changelog), i.previousVersion, i.version);
        if (releases.length) setDialog({ version: i.version, releases });
      }
      if (i.previousVersion !== i.version) platform.markSeen(i.version);
    }).catch(() => {});
    platform.updateState().then((s) => live && setState(s)).catch(() => {});
    const off = platform.onUpdate(setState);
    return () => { live = false; off(); };
  }, [platform]);

  useEffect(() => platform.onCommand((cmd) => {
    if (cmd.kind !== 'whats-new' || !info) return;
    setDialog({ version: info.version, releases: releasesBetween(parseChangelog(info.changelog), null, info.version).slice(0, 5) });
  }), [platform, info]);

  // Answers to "Check for Updates…" (background checks stay silent).
  useEffect(() => {
    const msg = state.kind === 'checking' ? 'Checking for updates…'
      : state.kind === 'none' && state.manual ? `You're up to date${info ? ` (Roadmap ${info.version})` : ''}.`
        : state.kind === 'error' && state.manual ? `Couldn't check for updates: ${state.message}`
          : state.kind === 'downloading' ? `Downloading Roadmap ${state.version}… ${state.percent}%`
            : null;
    setNote(msg);
    if (msg && state.kind !== 'checking' && state.kind !== 'downloading') {
      const t = setTimeout(() => setNote(null), 5000);
      return () => clearTimeout(t);
    }
  }, [state, info]);

  const ready = state.kind === 'ready' && dismissed !== state.version ? state : null;
  const pendingNotes = (s: Extract<UpdateState, { kind: 'ready' }>): Release[] => {
    const parsed = s.notes ? parseChangelog(s.notes) : [];
    if (parsed.length) return parsed;
    const lines = (s.notes ?? '').split('\n').map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean);
    return [{ version: s.version, items: lines.length ? lines : ['Improvements and fixes.'] }];
  };

  return (
    <>
      {ready && (
        <div className="update-card" role="status">
          <div className="update-text">
            <strong>Roadmap {ready.version} is ready</strong>
            <span className="muted small">Restart to finish updating. Your plans are saved.</span>
          </div>
          <div className="update-actions">
            <button className="link small" onClick={() => setDialog({ version: ready.version, releases: pendingNotes(ready) })}>What's new</button>
            <button className="primary" onClick={() => platform.installUpdate()}>Restart</button>
            <button className="icon-btn small" aria-label="Later" title="Later (it installs when you quit)" onClick={() => setDismissed(ready.version)}><Icon name="close" size={12} /></button>
          </div>
        </div>
      )}
      {!ready && note && <div className="update-card small-note" role="status"><span className="small">{note}</span></div>}
      {dialog && <WhatsNew version={dialog.version} releases={dialog.releases} onClose={() => setDialog(null)} />}
    </>
  );
}
