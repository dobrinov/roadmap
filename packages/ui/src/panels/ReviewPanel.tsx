import { useState } from 'react';
import {
  type DateChange, type Doc, dateChangesText, describeDateChange, formatLong, markDateChangesShared, removeDateChange,
} from '@gantt/core';
import { dateChangesSvg, svgToPng } from '../export';
import type { Platform } from '../platform';
import type { Theme } from '../theme';
import { Icon } from '../icons';

/**
 * The date changes you chose to log, ready to share with stakeholders: copy them as text or a picture,
 * leave some out, then mark them shared.
 */
export function ReviewPanel({ doc, theme, platform, commit, onSelect, onClose }: {
  doc: Doc; theme: Theme; platform: Platform;
  commit: (text: string, message: string) => void;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const open = doc.dateChanges.filter((c) => !c.shared);
  const shared = doc.dateChanges.filter((c) => c.shared).reverse();
  const [showShared, setShowShared] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(null), 2500); };

  const picture = async (changes: DateChange[]) => {
    const rows = changes.map((c) => describeDateChange(doc, c));
    const since = Math.min(...changes.map((c) => c.on));
    const svg = dateChangesSvg({
      title: `${doc.title ?? 'Plan'}: date changes`,
      subtitle: changes.length ? `Since ${formatLong(since)}` : undefined,
      rows, theme: { bg: '#FFFFFF', text: '#18181B', muted: '#52525B', faint: '#A1A1AA', line: '#ECECEC', risk: '#DC2626', ok: '#16A34A', font: theme.font },
    });
    return svgToPng(svg, 2);
  };
  const copyPicture = async () => {
    try {
      const png = await picture(open);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }) })]);
      flash('Picture copied');
    } catch {
      // Some places can't put pictures on the clipboard: save it instead.
      if (await platform.saveExport(`${doc.title ?? 'plan'} date changes.png`, 'png', await picture(open))) flash('Picture saved');
    }
  };
  const copyText = async () => {
    try { await navigator.clipboard.writeText(dateChangesText(doc, open)); flash('Text copied'); } catch { flash('Couldn’t copy'); }
  };

  const row = (c: DateChange) => {
    const v = describeDateChange(doc, c);
    return (
      <div key={c.line} className="rv-row">
        <button className="rv-main" onClick={() => doc.itemById.has(c.id) && onSelect(c.id)} title={doc.itemById.has(c.id) ? 'Show it on the chart' : 'This phase is no longer in the plan'}>
          <span className="rv-title">{v.title}</span>
          <span className="rv-dates"><s>{v.from}</s> → <b>{v.to}</b></span>
          <span className={`rv-shift${v.days > 0 ? ' later' : v.days < 0 ? ' earlier' : ''}`}>{v.shift}</span>
        </button>
        <button className="icon-btn small rv-x" aria-label={`Leave out: ${v.title}`} title="Leave it out (it won't be shared)"
          onClick={() => commit(removeDateChange(doc, c.line), `Left out the change to ${v.title}`)}>
          <Icon name="close" size={14} strokeWidth={2} />
        </button>
      </div>
    );
  };

  return (
    <aside className="side wide" aria-label="Date changes">
      <div className="side-head">
        <h2>Date changes</h2>
        <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
      </div>
      <div className="side-body">
        <section className="rv-section">
          <div className="rv-head">
            <h3>To share <span className="rv-count">{open.length}</span></h3>
          </div>
          <p className="muted small">When dates move, you’re asked whether to log the change. What you logged since you last shared is here. Leave out any you don’t want to tell people about.</p>
          {open.length === 0 && <p className="faint small">Nothing logged since you last shared.</p>}
          {open.map(row)}
          {open.length > 0 && (
            <div className="rv-actions">
              <button className="small" onClick={copyText}><Icon name="copy" size={13} /> Copy as text</button>
              <button className="small" onClick={copyPicture}><Icon name="image" size={13} /> Copy as picture</button>
              <button className="small" onClick={async () => { if (await platform.saveExport(`${doc.title ?? 'plan'} date changes.png`, 'png', await picture(open))) flash('Picture saved'); }}>Save picture…</button>
              <span className="grow" />
              <button className="small primary" title="They stay in the file, marked shared, and the next changes start a new list"
                onClick={() => commit(markDateChangesShared(doc), `Marked ${open.length} date change${open.length === 1 ? '' : 's'} as shared`)}>Mark as shared</button>
            </div>
          )}
          {note && <p className="small rv-note" role="status">{note}</p>}
        </section>

        {shared.length > 0 && (
          <section className="rv-section">
            <button className="link small" onClick={() => setShowShared(!showShared)}>{showShared ? 'Hide' : 'Show'} changes already shared ({shared.length})</button>
            {showShared && shared.map(row)}
          </section>
        )}
      </div>
    </aside>
  );
}
