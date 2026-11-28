import { Fragment, type ReactNode } from 'react';
import { Icon } from './icons';

export interface Release {
  version: string;
  date?: string;
  items: string[];
}

const cmp = (a: string, b: string) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};

/** Reads CHANGELOG.md: "## 1.2.0 — 2026-11-27" headings with "- " bullets under them. */
export function parseChangelog(md: string): Release[] {
  const out: Release[] = [];
  let cur: Release | null = null;
  for (const line of md.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const h = /^##\s+v?(\d+\.\d+\.\d+)\s*(?:[—–-]\s*(.+))?$/.exec(line.trim());
    if (h) { cur = { version: h[1]!, date: h[2]?.trim(), items: [] }; out.push(cur); continue; }
    const b = /^\s*[-*]\s+(.*)$/.exec(line);
    if (b && cur) cur.items.push(b[1]!);
    else if (cur && line.trim() && cur.items.length) cur.items[cur.items.length - 1] += ` ${line.trim()}`;
  }
  return out;
}

/** Releases newer than `since` and up to `upTo` (all of them when `since` is null). */
export function releasesBetween(all: Release[], since: string | null, upTo: string): Release[] {
  return all.filter((r) => cmp(r.version, upTo) <= 0 && (since === null || cmp(r.version, since) > 0));
}

export function isNewer(a: string, b: string): boolean {
  return cmp(a, b) > 0;
}

/** **bold** and `code` — all the formatting a changelog bullet needs. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function WhatsNew({ releases, version, onClose }: { releases: Release[]; version: string; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal whats-new" role="dialog" aria-label="What's new">
        <div className="modal-head">
          <h2>What's new in Roadmap {version}</h2>
          <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
        </div>
        <div className="whats-new-body">
          {releases.length === 0 && <p className="muted">Nothing new to show.</p>}
          {releases.map((r, k) => (
            <section key={r.version}>
              {(releases.length > 1 || k > 0) && <h3>{r.version}{r.date ? <span className="faint"> · {r.date}</span> : null}</h3>}
              <ul>{r.items.map((it, i) => <li key={i}>{inline(it)}</li>)}</ul>
            </section>
          ))}
        </div>
        <div className="modal-foot">
          <button className="primary" onClick={onClose}>Got it</button>
        </div>
      </div>
    </div>
  );
}
