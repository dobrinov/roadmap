import { useState } from 'react';
import {
  type DateChange, type Day, type Doc, dateChangeText, dateChangesText, describeDateChange, formatLong, removeDateChange,
} from '@gantt/core';
import { dateChangesSvg, svgToPng } from '../export';
import type { Platform } from '../platform';
import type { Theme } from '../theme';
import { Icon } from '../icons';

/**
 * The log of date changes: what moved and when, grouped by the day it was logged, newest first.
 * Copy one change, or a whole day as text or a picture, to tell people about it.
 */
export function DateLog({ doc, theme, platform, commit, onSelect }: {
  doc: Doc; theme: Theme; platform: Platform;
  commit: (text: string, message: string) => void;
  onSelect: (id: string) => void;
}) {
  const [note, setNote] = useState<string | null>(null);
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(null), 2500); };

  const days = new Map<Day, DateChange[]>();
  for (const c of doc.dateChanges) days.set(c.on, [...(days.get(c.on) ?? []), c]);
  const groups = [...days.entries()].sort((a, b) => b[0] - a[0]);
  const title = doc.title ?? 'Plan';

  const copyText = async (text: string) => {
    try { await navigator.clipboard.writeText(text); flash('Copied'); } catch { flash('Couldn’t copy'); }
  };
  const picture = (on: Day, changes: DateChange[]) => svgToPng(dateChangesSvg({
    title: `${title}: date changes`, subtitle: formatLong(on), rows: changes.map((c) => describeDateChange(doc, c)),
    theme: { bg: '#FFFFFF', text: '#18181B', muted: '#52525B', faint: '#A1A1AA', line: '#ECECEC', risk: '#DC2626', ok: '#16A34A', font: theme.font },
  }), 2);
  const copyPicture = async (on: Day, changes: DateChange[]) => {
    const name = `${title} date changes ${formatLong(on)}.png`;
    try {
      const png = await picture(on, changes);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }) })]);
      flash('Picture copied');
    } catch {
      // Some places can't put pictures on the clipboard: save it instead.
      if (await platform.saveExport(name, 'png', await picture(on, changes))) flash('Picture saved');
    }
  };

  return (
    <div className="dl">
      {groups.length === 0 && <p className="faint small">Nothing logged yet. When dates move, you’re asked whether to log the change, and what you log shows here.</p>}
      {groups.map(([on, changes]) => (
        <section key={on} className="dl-day">
          <div className="dl-head">
            <h3>{formatLong(on)}</h3>
            <button className="link dl-copy" aria-label={`Copy the changes from ${formatLong(on)} as text`} title="Copy this day’s changes as text"
              onClick={() => void copyText(dateChangesText(doc, changes, `${title}: date changes, ${formatLong(on)}`))}>
              Copy
            </button>
            <button className="link dl-copy" aria-label={`Copy the changes from ${formatLong(on)} as a picture`} title="Copy this day’s changes as a picture"
              onClick={() => void copyPicture(on, changes)}>
              Picture
            </button>
          </div>
          {changes.map((c) => {
            const v = describeDateChange(doc, c);
            const there = doc.itemById.has(c.id);
            return (
              <div key={c.line} className="rv-row">
                <button className="rv-main dl-main" onClick={() => there && onSelect(c.id)} title={there ? `${v.title} · show it on the chart` : `${v.title} · no longer in the plan`}>
                  <span className="rv-title">{v.title}</span>
                  <span className="dl-when">
                    <s>{v.from}</s> → <b>{v.to}</b>
                    <span className={`rv-shift ${v.tone}`}>{v.shift}</span>
                  </span>
                  {v.reason && <span className="dl-why">{v.reason}</span>}
                </button>
                <span className="dl-acts">
                <button className="icon-btn small rv-x" aria-label={`Copy: ${v.title}`} data-tip="Copy as text" onClick={() => void copyText(dateChangeText(v))}>
                  <Icon name="copy" size={13} />
                </button>
                <button className="icon-btn small rv-x" aria-label={`Remove from the log: ${v.title}`} data-tip="Remove from the log"
                  onClick={() => commit(removeDateChange(doc, c.line), `Removed the logged change to ${v.title}`)}>
                  <Icon name="close" size={14} strokeWidth={2} />
                </button>
                </span>
              </div>
            );
          })}
        </section>
      ))}
      {note && <p className="small rv-note" role="status">{note}</p>}
    </div>
  );
}
