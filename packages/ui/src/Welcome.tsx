import { useEffect, useState } from 'react';
import type { PlanFile, Platform } from './platform';
import { AppMark, Icon } from './icons';

export function Welcome({ platform, onOpen, onNew, onNewSpace }: { platform: Platform; onOpen: (f: PlanFile) => void; onNew: () => void; onNewSpace: () => void }) {
  const [recent, setRecent] = useState<Array<{ path: string; name: string }>>([]);
  const [error, setError] = useState('');
  useEffect(() => { platform.recent().then(setRecent).catch(() => setRecent([])); }, [platform]);

  const openRecent = async (path: string) => {
    try { onOpen(await platform.readFile(path)); } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <AppMark size={48} />
        <h1>Roadmap</h1>
        <p className="muted">Timelines in plain-text files. Comment on the chart and Claude updates the file.</p>
        <div className="welcome-actions">
          <button className="primary" onClick={onNew}><Icon name="plus" size={14} /> New plan</button>
          <button onClick={async () => { const f = await platform.openFile(); if (f) onOpen(f); }}><Icon name="open" size={14} /> Open…</button>
          <button onClick={onNewSpace} title="Combine several team plans into one company roadmap"><Icon name="company" size={14} /> Company view…</button>
        </div>
        {recent.length > 0 && (
          <div className="recent">
            <span className="faint small">Recent</span>
            {recent.map((r) => (
              <button key={r.path} className="recent-item" onClick={() => openRecent(r.path)} title={r.path}>
                <Icon name={/\.(plan|gantt)space$/i.test(r.name) ? 'company' : 'file'} size={14} /> {r.name}
              </button>
            ))}
          </div>
        )}
        {error && <p className="error-text">{error}</p>}
      </div>
    </div>
  );
}
