import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Company, type Doc, type TeamRef, buildCompany, computeIssues, countable, isSpacePath, itemTitle, parse, parseSpace,
  replaceLines, setDone, setFixed, splitCompanyId, teamIdFor,
} from '@gantt/core';
import { Chart } from './Chart';
import { computeLayout, defaultView, type ViewState, type Zoom } from './layout';
import type { PlanFile, Platform, SaveMeta, Settings } from './platform';
import { applyTheme, themeFor } from './theme';
import { Icon } from './icons';
import { DoneToggle, KeyBar } from './KeyBar';
import { CommentBox } from './CommentBox';
import { IssuesPanel } from './panels/IssuesPanel';
import { HistoryPanel } from './panels/HistoryPanel';
import { ExportDialog } from './panels/ExportDialog';
import { SettingsDialog } from './panels/SettingsDialog';
import { NewPlanDialog } from './panels/NewPlanDialog';
import { SourcePanel } from './panels/SourcePanel';
import { CompanyPanel } from './panels/CompanyPanel';
import { Presentation } from './Presentation';
import { Welcome } from './Welcome';
import { Updates } from './Updates';

type Panel = null | 'issues' | 'history' | 'export' | 'settings' | 'new' | 'source' | 'present' | 'company';

export interface Toast {
  message: string;
  undo?: { path: string; text: string };
}

/** A team plan listed in the open company view. */
interface TeamState {
  ref: TeamRef;
  file: PlanFile | null;
  error?: string;
}

export function App({ platform }: { platform: Platform }) {
  return (
    <>
      <Workspace platform={platform} />
      <Updates platform={platform} />
    </>
  );
}

function Workspace({ platform }: { platform: Platform }) {
  const [file, setFile] = useState<PlanFile | null>(null);
  const [text, setText] = useState('');
  const [teams, setTeams] = useState<TeamState[]>([]);
  /** The company view to go back to after drilling into a team's plan. */
  const [back, setBack] = useState<{ path: string; title: string } | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [prefersDark, setPrefersDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const [view, setView] = useState<ViewState>({ zoom: 'month', collapsed: {}, hiddenPhases: {} });
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [showKey, setShowKey] = useState(false);
  const [allDeps, setAllDeps] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const fileRef = useRef<PlanFile | null>(null);
  fileRef.current = file;

  const isSpace = !!file && isSpacePath(file.path);
  const space = useMemo(() => (isSpace ? parseSpace(text) : null), [isSpace, text]);
  const company: Company | null = useMemo(() => {
    if (!space) return null;
    return buildCompany(space, teams.map((t) => ({ ref: t.ref, doc: t.file ? parse(t.file.text) : null, error: t.error })));
  }, [space, teams]);
  const doc: Doc | null = useMemo(() => (company ? company.doc : file ? parse(text) : null), [company, file, text]);
  const issues = useMemo(() => (doc ? computeIssues(doc) : []), [doc]);
  const theme = useMemo(() => themeFor({ ...settings?.brand, ...doc?.brand }, settings?.theme ?? 'system', prefersDark), [doc?.brand, settings, prefersDark]);
  const layout = useMemo(() => (doc ? computeLayout(doc, view, issues) : null), [doc, view, issues]);

  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setPrefersDark(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  useEffect(() => { platform.getSettings().then(setSettings); }, [platform]);

  // Logo: the plan's own, else the default from settings.
  useEffect(() => {
    let live = true;
    if (file && doc?.brand.logo) platform.resolveAsset(file.path, doc.brand.logo).then((u) => live && setLogo(u));
    else setLogo(settings?.logo ?? null);
    return () => { live = false; };
  }, [file, doc?.brand.logo, settings?.logo, platform]);

  const open = useCallback((f: PlanFile, opts: { back?: { path: string; title: string }; focusInitiative?: string } = {}) => {
    const spaceFile = isSpacePath(f.path);
    setFile(f);
    setText(f.text);
    setTeams([]);
    setBack(opts.back ?? null);
    if (spaceFile) setView({ zoom: 'month', collapsed: {}, hiddenPhases: {}, company: true });
    else {
      const d = parse(f.text);
      const v = defaultView(d);
      // Drilling down from the company view: show only the vision holding that initiative.
      const focus = opts.focusInitiative && d.initiatives.find((i) => i.id === opts.focusInitiative);
      if (focus) for (const vis of d.visions) v.collapsed[vis.id] = vis.id !== focus.visionId;
      setView(v);
    }
    setSelected(null);
    setPanel(null);
    if (!spaceFile) platform.watch(f.path);
    document.title = f.name;
  }, [platform]);

  // A company view loads its team plans whenever its list of teams changes.
  const teamKey = space ? space.teams.map((t) => `${t.id}=${t.path}=${t.name ?? ''}`).join('|') : '';
  useEffect(() => {
    if (!space || !file) return;
    let live = true;
    Promise.all(space.teams.map(async (ref): Promise<TeamState> => {
      try { return { ref, file: await platform.readLinked(file.path, ref.path) }; } catch (e) { return { ref, file: null, error: (e as Error).message }; }
    })).then((ts) => {
      if (!live) return;
      setTeams(ts);
      platform.watch([file.path, ...ts.flatMap((t) => (t.file ? [t.file.path] : []))]);
    });
    return () => { live = false; };
  }, [teamKey, file?.path, platform]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    platform.restore().then((f) => { if (f) open(f); }).catch(() => {});
  }, [platform, open]);

  useEffect(() => platform.onExternalChange((f) => {
    if (f.path === fileRef.current?.path) setText((cur) => (cur === f.text ? cur : f.text));
    else setTeams((ts) => ts.map((t) => (t.file?.path === f.path ? { ...t, file: f } : t)));
    setToast({ message: `Updated from ${f.name} on disk` });
  }), [platform]);

  const startSpace = useCallback(async () => {
    const f = await platform.createSpace();
    if (f) open(f);
  }, [platform, open]);

  useEffect(() => platform.onCommand((cmd) => {
    if (cmd.kind === 'open') open(cmd.file);
    else if (cmd.kind === 'new') setPanel('new');
    else if (cmd.kind === 'new-space') void startSpace();
    else if (cmd.kind === 'present') setPanel((p) => (p === 'present' ? null : 'present'));
    else if (cmd.kind === 'export') setPanel('export');
  }), [platform, open, startSpace]);

  /** Every change goes through here: it's saved to its file and recorded in that file's history. */
  const saveTo = useCallback(async (path: string, next: string, prev: string, meta: SaveMeta, undoable = true) => {
    if (next === prev) return;
    if (path === fileRef.current?.path) setText(next);
    else setTeams((ts) => ts.map((t) => (t.file?.path === path ? { ...t, file: { ...t.file, text: next } } : t)));
    await platform.saveFile(path, next, meta);
    setToast(undoable ? { message: meta.message, undo: { path, text: prev } } : { message: meta.message });
  }, [platform]);

  const commit = useCallback((next: string, meta: SaveMeta, undoable = true) => {
    if (!file) return Promise.resolve();
    return saveTo(file.path, next, text, meta, undoable);
  }, [file, text, saveTo]);

  const undo = useCallback(async () => {
    if (!toast?.undo) return;
    const { path, text: t } = toast.undo;
    if (path === fileRef.current?.path) setText(t);
    else setTeams((ts) => ts.map((x) => (x.file?.path === path ? { ...x, file: { ...x.file, text: t } } : x)));
    await platform.saveFile(path, t, { author: 'you', source: 'undo', message: `Undid: ${toast.message}` });
    setToast({ message: 'Undone' });
  }, [toast, platform]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 12000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'Escape') { setSelected(null); if (panel && panel !== 'present') setPanel(null); }
      if (!doc || e.metaKey || e.ctrlKey || e.altKey) return;
      const z: Record<string, Zoom> = { w: 'week', m: 'month', q: 'quarter' };
      if (z[e.key]) setView((v) => ({ ...v, zoom: z[e.key]! }));
      if (e.key === 'd') setView((v) => ({ ...v, showDone: !v.showDone }));
      if (e.key === 'p') setPanel('present');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, panel]);

  /** Company view → a team's plan, optionally focused on one initiative. */
  const openTeam = useCallback((teamId: string, initiativeId?: string) => {
    const t = teams.find((x) => x.ref.id === teamId);
    if (!t?.file || !file) return;
    open(t.file, { back: { path: file.path, title: space?.title ?? file.name }, focusInitiative: initiativeId });
  }, [teams, file, space, open]);

  const goBack = useCallback(async () => {
    if (!back) return;
    try { open(await platform.readFile(back.path)); } catch (e) { setToast({ message: (e as Error).message }); }
  }, [back, platform, open]);

  if (!file || !doc || !layout) {
    return (
      <>
        <Welcome platform={platform} onOpen={(f) => open(f)} onNew={() => setPanel('new')} onNewSpace={startSpace} />
        {panel === 'new' && <NewPlanDialog platform={platform} brand={settings?.brand} onClose={() => setPanel(null)} onCreated={(f) => open(f)} />}
      </>
    );
  }

  // The company view only counts what needs attention; "still open" notes belong to each team.
  const counted = countable(issues).filter((i) => !company || i.severity === 'error' || i.severity === 'warning');
  const problems = company?.problems.length ?? 0;
  const errors = counted.filter((i) => i.severity === 'error').length + problems;
  const teamName = (id: string) => company?.doc.visions.find((v) => company.teamOfVision.get(v.id) === id)?.title ?? id;

  /** Comment box and quick actions for one item of a plan (this one, or a team's plan in the company view). */
  const itemActions = (target: { doc: Doc; path: string; text: string; localId: string; teamId?: string }) => {
    const it = target.doc.itemById.get(target.localId);
    if (!it) return null;
    const save = (next: string, meta: SaveMeta) => saveTo(target.path, next, target.text, meta);
    return (
      <div className="popover-actions">
        <CommentBox
          key={`${target.path}:${target.localId}`}
          placeholder={`Comment, e.g. "Apple needs 2 more weeks"`}
          onSend={async (msg, onProgress) => {
            const res = await platform.askClaude({ path: target.path, text: target.text, instruction: msg, focus: { itemId: target.localId }, mode: 'edit' }, onProgress);
            if (res.ok && res.text) await save(res.text, { author: 'claude', source: 'comment', message: `${res.summary}` });
            return res;
          }}
        />
        <div className="quick">
          <button onClick={() => {
            // Finishing the last open item hides the whole initiative, so close its popover too (Undo brings it back).
            const ini = target.doc.initiatives.find((i) => i.id === it.initiativeId);
            const hides = !it.done && !view.showDone && !!ini && ini.items.every((x) => x.done || x.id === it.id);
            if (hides) setSelected(null);
            void save(setDone(target.doc, it.id, !it.done), { author: 'you', source: 'chart', message: `${itemTitle(target.doc, it)} marked ${it.done ? 'open' : 'done'}${hides ? `. ${ini!.title} is finished and hidden (D shows it)` : ''}` });
          }}>
            {it.done ? 'Mark open' : 'Mark done'}
          </button>
          <button title={it.fixed ? 'Make it a flexible goal Claude may move' : 'Lock it as an agreed date'}
            onClick={() => save(setFixed(target.doc, it.id, !it.fixed), { author: 'you', source: 'chart', message: `${itemTitle(target.doc, it)} is now ${it.fixed ? 'a flexible goal' : 'a fixed date'}` })}>
            {it.fixed ? 'Make flexible' : 'Make fixed'}
          </button>
          {target.teamId
            ? <button onClick={() => openTeam(target.teamId!, it.initiativeId)}>Open {teamName(target.teamId)} plan</button>
            : <button onClick={() => setPanel('source')}>Line {it.line + 1}</button>}
        </div>
      </div>
    );
  };

  const companyActions = (id: string) => {
    if (!company) return null;
    if (id.startsWith('#')) {
      const origin = company.initiativeOrigin.get(id.slice(1));
      const t = origin && teams.find((x) => x.ref.id === origin.team);
      if (!origin || !t?.file) return null;
      const f = t.file;
      return (
        <div className="popover-actions">
          <CommentBox
            key={id}
            placeholder={`Comment, e.g. "Push this to Q2"`}
            onSend={async (msg, onProgress) => {
              const res = await platform.askClaude({ path: f.path, text: f.text, instruction: msg, focus: { initiativeId: origin.id }, mode: 'edit' }, onProgress);
              if (res.ok && res.text) await saveTo(f.path, res.text, f.text, { author: 'claude', source: 'comment', message: `${teamName(origin.team)}: ${res.summary}` });
              return res;
            }}
          />
          <div className="quick">
            <button className="primary" onClick={() => openTeam(origin.team, origin.id)}>Open {teamName(origin.team)} plan</button>
          </div>
        </div>
      );
    }
    const sp = splitCompanyId(id);
    const t = sp && teams.find((x) => x.ref.id === sp.team);
    if (!sp || !t?.file) return null;
    return itemActions({ doc: parse(t.file.text), path: t.file.path, text: t.file.text, localId: sp.id, teamId: sp.team });
  };

  const addTeams = async () => {
    const picked = await platform.pickPlans(file.path);
    if (!picked.length || !space) return;
    const taken = space.teams.map((t) => t.id);
    const lines = picked.filter((p) => !space.teams.some((t) => t.path === p.path)).map((p) => {
      const id = teamIdFor(p.name, taken);
      taken.push(id);
      return `team ${id}  ${/\s/.test(p.path) ? `"${p.path}"` : p.path}${p.title ? `  "${p.title.replace(/"/g, "'")}"` : ''}`;
    });
    if (!lines.length) return;
    await commit(`${text.trimEnd()}\n${lines.join('\n')}\n`, { author: 'you', source: 'company', message: `Added ${lines.length} team plan${lines.length === 1 ? '' : 's'}` });
  };
  const removeTeam = (ref: TeamRef) =>
    commit(replaceLines(text, new Map([[ref.line, null]])), { author: 'you', source: 'company', message: `Removed ${teamName(ref.id)} from the company view` });

  return (
    <div className="app">
      <header className="topbar">
        <div className="title">
          {back && (
            <button className="back-btn" onClick={goBack} title={`Back to ${back.title}`}><Icon name="left" size={12} /> {back.title}</button>
          )}
          {logo && <img src={logo} alt="" className="logo" />}
          <span className="plan-name">{doc.title ?? file.name}</span>
          <button className="file-name" title="Show the file" onClick={() => setPanel(panel === 'source' ? null : 'source')}>
            {company ? `${teams.length} team plan${teams.length === 1 ? '' : 's'}` : file.name}
          </button>
        </div>
        <div className="actions">
          {(counted.length > 0 || problems > 0) && (
            <button className={`issues-pill ${errors ? 'risk' : 'watch'}`} onClick={() => setPanel(panel === (company ? 'company' : 'issues') ? null : company ? 'company' : 'issues')}
              title={[...(company?.problems.map((p) => p.message) ?? []), ...counted.map((i) => i.title)].slice(0, 3).join('\n')}>
              <span className="dot" />{counted.length + problems} issue{counted.length + problems === 1 ? '' : 's'}
            </button>
          )}
          {company && (
            <div className="segmented" role="group" aria-label="Show">
              <button aria-pressed={!view.attention} onClick={() => setView({ ...view, attention: false })}>Everything</button>
              <button aria-pressed={!!view.attention} onClick={() => setView({ ...view, attention: true })}>Needs attention</button>
            </div>
          )}
          <DoneToggle view={view} hidden={layout.doneLanes} onView={setView} />
          <div className="segmented" role="group" aria-label="Zoom">
            {(['week', 'month', 'quarter'] as Zoom[]).map((z) => (
              <button key={z} aria-pressed={view.zoom === z} onClick={() => setView({ ...view, zoom: z })}
                title={company
                  ? { week: 'Weeks: every initiative with its phases (W)', month: 'Months: one bar per initiative (M)', quarter: 'Quarters: teams and launches (Q)' }[z]
                  : { week: 'Weeks: every phase on its own row (W)', month: 'Months: initiatives, phases on one line (M)', quarter: 'Quarters: visions and launches (Q)' }[z]}>
                {z[0]!.toUpperCase()}
              </button>
            ))}
          </div>
          <button className={`icon-btn${showKey ? ' on' : ''}`} aria-label="Key and filters" title="Key and filters" onClick={() => setShowKey(!showKey)}><Icon name="key" /></button>
          {company && (
            <button className={`icon-btn${panel === 'company' ? ' on' : ''}`} aria-label="Teams" title="Teams" onClick={() => setPanel(panel === 'company' ? null : 'company')}><Icon name="company" /></button>
          )}
          <button className="icon-btn" aria-label="Present" title="Present (P)" onClick={() => setPanel('present')}><Icon name="present" /></button>
          {!company && (
            <button className={`icon-btn${panel === 'history' ? ' on' : ''}`} aria-label="History" title="History" onClick={() => setPanel(panel === 'history' ? null : 'history')}><Icon name="history" /></button>
          )}
          <button className="icon-btn" aria-label="Export" title="Export" onClick={() => setPanel('export')}><Icon name="export" /></button>
          <button className="icon-btn" aria-label="Settings and branding" title="Settings and branding" onClick={() => setPanel('settings')}><Icon name="settings" /></button>
        </div>
      </header>

      {showKey && (
        <KeyBar doc={doc} view={view} onView={setView} allDeps={allDeps} onAllDeps={setAllDeps} />
      )}

      <div className="body">
        <main className="main">
          <Chart
            doc={doc} layout={layout} theme={theme} issues={issues} allDeps={allDeps}
            selected={selected} onSelect={setSelected}
            onToggle={(id) => setView((v) => ({ ...v, collapsed: { ...v.collapsed, [id]: !(v.collapsed[id] ?? false) } }))}
            onOpenGroup={company ? (visionId) => { const t = company.teamOfVision.get(visionId); if (t) openTeam(t); } : undefined}
            openGroupLabel="Open the team's plan"
            renderPopoverActions={(id) => (company ? companyActions(id) : id.startsWith('#') ? null : itemActions({ doc, path: file.path, text, localId: id }))}
          />
        </main>
        {panel === 'issues' && !company && (
          <IssuesPanel doc={doc} issues={issues} platform={platform} path={file.path} text={text}
            onSelect={(id) => setSelected(id)} onApply={commit} onClose={() => setPanel(null)} />
        )}
        {panel === 'company' && company && (
          <CompanyPanel company={company} issues={issues} teams={teams.map((t) => ({ ref: t.ref, name: teamName(t.ref.id), loaded: !!t.file, error: t.error }))}
            onSelect={setSelected} onOpenTeam={openTeam} onAddTeams={addTeams} onRemoveTeam={removeTeam} onClose={() => setPanel(null)} />
        )}
        {panel === 'history' && !company && (
          <HistoryPanel platform={platform} path={file.path} current={text} onRevert={commit} onClose={() => setPanel(null)} />
        )}
        {panel === 'source' && (
          <SourcePanel text={text} title={company ? 'Company view file' : 'Plan file'} check={company ? (t) => parseSpace(t).diagnostics : undefined} selectedLine={selected && !company ? doc.itemById.get(selected)?.line : undefined}
            onSave={(t) => commit(t, { author: 'you', source: 'editor', message: 'Edited the file' })} onClose={() => setPanel(null)} />
        )}
      </div>

      {panel === 'export' && <ExportDialog doc={doc} file={file} view={view} theme={theme} logo={logo} platform={platform} onClose={() => setPanel(null)} />}
      {panel === 'settings' && settings && (
        <SettingsDialog platform={platform} settings={settings} onSettings={setSettings} doc={doc} text={text} path={file.path}
          onPlanChange={(t, msg) => commit(t, { author: 'you', source: 'branding', message: msg })} onClose={() => setPanel(null)} />
      )}
      {panel === 'new' && <NewPlanDialog platform={platform} brand={settings?.brand} onClose={() => setPanel(null)} onCreated={(f) => open(f)} />}
      {panel === 'present' && (
        <Presentation doc={doc} issues={issues} theme={theme} logo={logo} platform={platform} path={file.path} company={!!company} onExit={() => setPanel(null)} />
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.undo && <button onClick={undo}>Undo</button>}
          {toast.undo && !company && toast.undo.path === file.path && <button onClick={() => { setToast(null); setPanel('history'); }}>History</button>}
        </div>
      )}
    </div>
  );
}
