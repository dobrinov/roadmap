import { useMemo, useState } from 'react';
import { type Doc, computeIssues, docToday } from '@gantt/core';
import { boardHtml, buildBoard, missingWords } from '../overview';
import { type ExportPrefs, embedSnippet, exportHtml, exportSvg, loadExportPrefs, saveExportPrefs, sharedView, svgToPng } from '../export';
import type { ViewState } from '../layout';
import type { ExportKind, PlanFile, Platform } from '../platform';
import { type Theme, darkTheme, lightTheme } from '../theme';
import { Icon } from '../icons';

const FORMATS: Array<{ kind: ExportKind; name: string; desc: string }> = [
  { kind: 'html', name: 'HTML', desc: 'One interactive file. Zoom, hover and click work offline, no server needed.' },
  { kind: 'js', name: 'Embed', desc: 'A script that shows any .roadmap file inside Confluence, Notion or your own pages.' },
  { kind: 'svg', name: 'SVG', desc: 'A sharp picture for docs, Figma and slides. Text stays selectable.' },
  { kind: 'png', name: 'PNG', desc: 'An image at 2× for Slack, email and presentations.' },
];

/** Share: present it, or export it as a file. */
export function ExportDialog({ doc, file, view, allDeps = false, theme, logo, platform, onClose, onPresent, initialTab = 'present', selection }: {
  doc: Doc; file: PlanFile; view: ViewState;
  /** Whether the app shows every dependency line: the export starts the same way. */
  allDeps?: boolean;
  theme: Theme; logo: string | null; platform: Platform; onClose: () => void;
  onPresent: () => void; initialTab?: 'present' | 'export';
  /** Exporting only the phases and launches picked with Cmd/Ctrl+click: how many. Present and the link don't apply. */
  selection?: number;
}) {
  const [tab, setTab] = useState<'present' | 'export'>(initialTab);
  // The last format and options chosen come back next time.
  const [prefs, setPrefs] = useState<ExportPrefs>(loadExportPrefs);
  const set = (patch: Partial<ExportPrefs>) => setPrefs((p) => { const next = { ...p, ...patch }; saveExportPrefs(next); return next; });
  const { look, today, legend } = prefs;
  // The embed isn't offered for the company view; fall back to HTML there.
  // A selection is exported as a picture only: an HTML file carries the whole plan's text, not just what was picked.
  const kind: ExportKind = selection ? (prefs.kind === 'svg' ? 'svg' : 'png') : view.company && prefs.kind === 'js' ? 'html' : prefs.kind;
  const [deps, setDeps] = useState(allDeps);
  const [showOpts, setShowOpts] = useState(false);
  const [status, setStatus] = useState('');
  /** The zoom the shared link opens in: the one you're looking at, unless you pick another. */
  const [linkZoom, setLinkZoom] = useState(view.zoom);
  const link = platform.planLink?.(file.path, { zoom: linkZoom }) ?? null;
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: the link is shown to copy by hand */ }
  };

  const exportTheme: Theme = look === 'light' ? { ...lightTheme, accent: theme.accent, font: theme.font } : look === 'dark' ? { ...darkTheme, accent: theme.accent, font: theme.font } : theme;
  const svg = useMemo(() => exportSvg(doc, {
    view, theme: exportTheme, logo, dependencies: deps, todayLine: today, legend, transparent: look === 'transparent',
  }), [doc, view, exportTheme, logo, deps, today, legend, look]);
  const base = file.name.replace(/\.(roadmap|(plan|gantt)(space)?)$/i, '') + (selection ? '-selection' : '');
  const formats = selection ? FORMATS.filter((f) => f.kind === 'svg' || f.kind === 'png') : view.company ? FORMATS.filter((f) => f.kind !== 'js') : FORMATS;
  const current = FORMATS.find((f) => f.kind === kind)!;
  // The high-level and external views export as a page of their own: for customers, nothing but what they may see.
  const page = useMemo(() => {
    if (!view.board || selection) return null;
    const board = buildBoard(doc, computeIssues(doc), view.board, docToday(doc), view.reach);
    return {
      board, missing: missingWords(board).length,
      html: boardHtml(board, { title: doc.title ?? base, brand: doc.brand.name, logo, font: doc.brand.font }),
    };
  }, [doc, view.board, view.reach, selection, base, logo]);
  const savePage = async () => {
    if (!page) return;
    try {
      const ok = await platform.saveExport(`${base}-${view.board === 'external' ? 'update' : 'overview'}.html`, 'html', page.html);
      setStatus(ok ? 'Saved.' : '');
    } catch (e) { setStatus(`Export failed: ${(e as Error).message}`); }
  };

  const run = async () => {
    setStatus('Exporting…');
    try {
      let ok = false;
      if (kind === 'svg') ok = await platform.saveExport(`${base}.svg`, 'svg', svg);
      else if (kind === 'png') ok = await platform.saveExport(`${base}.png`, 'png', await svgToPng(svg, 2));
      else if (kind === 'html') {
        const viewer = await platform.viewerScript();
        ok = await platform.saveExport(`${base}.html`, 'html', exportHtml({
          text: doc.text, title: doc.title ?? base, viewer, logo, theme: exportTheme.dark ? 'dark' : 'light', company: view.company,
          view: sharedView(view), deps, leaveOut: { comments: !prefs.comments, dateLog: !prefs.dateLog },
        }));
      } else if (kind === 'js') {
        ok = await platform.saveExport('plan-embed.js', 'js', await platform.viewerScript());
      }
      setStatus(ok ? (kind === 'js' ? 'Saved. Paste this next to your .roadmap file:' : 'Saved.') : '');
    } catch (e) {
      setStatus(`Export failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal share" role="dialog" aria-label="Share">
        <div className="modal-head">
          <h2>{selection ? `Export ${selection} selected` : `Share ${doc.title ?? ''}`}</h2>
          <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
        </div>
        {!selection && <div className="segmented self-start" role="tablist">
          <button role="tab" aria-selected={tab === 'present'} aria-pressed={tab === 'present'} onClick={() => setTab('present')}><Icon name="play" size={12} /> Present</button>
          <button role="tab" aria-selected={tab === 'export'} aria-pressed={tab === 'export'} onClick={() => setTab('export')}><Icon name="export" size={12} /> Export</button>
        </div>}
        {tab === 'present' && (
          <>
            <div className="export-preview" dangerouslySetInnerHTML={{ __html: svg.replace(/^<\?xml[^>]*>/, '') }} />
            <p className="muted small">Full screen, in your colours and with your logo: a title slide with the key dates, a slide for each goal, what changed and what needs attention. You choose the slides before it starts. Arrow keys move between them, Esc leaves.</p>
            {link ? (
              <div className="field">
                <span className="lab">Link to this plan</span>
                <div className="row gap">
                  <input className="grow" readOnly value={link} aria-label="Link to this plan" onFocus={(e) => e.currentTarget.select()} />
                  <button className="small" onClick={copyLink}><Icon name={copied ? 'check' : 'copy'} size={12} /> {copied ? 'Copied' : 'Copy link'}</button>
                </div>
                <div className="row gap link-zoom">
                  <span className="small muted">Opens in</span>
                  <div className="segmented" role="group" aria-label="The link opens in">
                    {([['week', 'Weeks'], ['month', 'Months'], ['quarter', 'Quarters']] as const).map(([z, l]) => (
                      <button key={z} aria-pressed={linkZoom === z} onClick={() => { setLinkZoom(z); setCopied(false); }}>{l}</button>
                    ))}
                  </div>
                </div>
                <span className="faint small">Everyone who can open this site sees the plan as it is now, and every change. They can still change the zoom.</span>
              </div>
            ) : (
              <p className="faint small">Everyone you share the file with sees the same plan: put it in a shared drive or a git repository.</p>
            )}
            <div className="modal-foot"><button className="primary" onClick={onPresent}><Icon name="play" size={12} /> Present <kbd className="kbd on-dark">P</kbd></button></div>
          </>
        )}
        {tab === 'export' && page && (<>
          <p className="muted small">{view.board === 'external'
            ? 'One page for customers: what shipped, what’s coming soon and what’s later, in the words written for them. It carries nothing else from the plan, so it’s safe to send or post.'
            : 'One page for leadership: what shipped, what’s coming soon and what’s later, with teams, dates, risks and freezes. For inside the company.'}</p>
          {page.missing > 0 && <p className="small callout note">{page.missing} initiative{page.missing === 1 ? ' has' : 's have'} no description for customers, so {page.missing === 1 ? 'it is' : 'they are'} left out. Add one in its details, or mark it internal.</p>}
          <iframe className="export-page" title="Preview" sandbox="" srcDoc={page.html} />
          {status && <p className="small">{status}</p>}
          <div className="modal-foot"><button className="primary" onClick={savePage}>Export page</button></div>
        </>)}
        {tab === 'export' && !page && (<>
        <div className="segmented wide" role="radiogroup" aria-label="Format">
          {formats.map((f) => <button key={f.kind} role="radio" aria-checked={kind === f.kind} aria-pressed={kind === f.kind} onClick={() => { set({ kind: f.kind }); setStatus(''); }}>{f.name}</button>)}
        </div>
        <p className="muted small">{current.desc}</p>
        <div className="export-preview" dangerouslySetInnerHTML={{ __html: svg.replace(/^<\?xml[^>]*>/, '') }} />
        {kind !== 'js' && (
          <>
            <button className="link small" onClick={() => setShowOpts(!showOpts)} aria-expanded={showOpts}>
              <Icon name="chevron" size={10} style={{ transform: showOpts ? 'rotate(90deg)' : undefined }} /> Options
            </button>
            {showOpts && (
              <div className="opts">
                <div className="row gap">
                  <span className="faint small opt-label">Look</span>
                  {(['app', 'light', 'dark', 'transparent'] as const).map((l) => (
                    <button key={l} className={`chip-btn${look === l ? ' on' : ''}`} onClick={() => set({ look: l })}>{l === 'app' ? 'As in the app' : l[0]!.toUpperCase() + l.slice(1)}</button>
                  ))}
                </div>
                <div className="row gap">
                  <span className="faint small opt-label">Include</span>
                  <label><input type="checkbox" checked={deps} onChange={(e) => setDeps(e.target.checked)} /> Dependencies</label>
                  {kind !== 'html' && <label><input type="checkbox" checked={today} onChange={(e) => set({ today: e.target.checked })} /> Today line</label>}
                  {kind !== 'html' && <label><input type="checkbox" checked={legend} onChange={(e) => set({ legend: e.target.checked })} /> Legend</label>}
                </div>
                {kind === 'html' && (
                  <div className="row gap">
                    <span className="faint small opt-label">Plan text</span>
                    <label><input type="checkbox" checked={prefs.comments} onChange={(e) => set({ comments: e.target.checked })} /> Comments</label>
                    <label><input type="checkbox" checked={prefs.dateLog} onChange={(e) => set({ dateLog: e.target.checked })} /> Date log</label>
                  </div>
                )}
                <p className="faint small">{kind === 'html'
                  ? 'Opens with your current zoom and expanded rows. The file carries the plan\'s text: leave out comments and the date log if they are only for your team.'
                  : 'Uses your current zoom and expanded rows.'}</p>
              </div>
            )}
          </>
        )}
        {status && <p className="small">{status}</p>}
        {status.startsWith('Saved. Paste') && <pre className="snippet">{embedSnippet(file.name)}</pre>}
        <div className="modal-foot">
          <button className="primary" onClick={run}>Export {current.name}</button>
        </div>
        </>)}
      </div>
    </div>
  );
}
