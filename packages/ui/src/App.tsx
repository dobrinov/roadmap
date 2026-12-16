import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Company, type Day, type Doc, type TeamRef, addInitiative, addVision, buildCompany, deleteInitiative, deleteItem, deleteVision, setItemLabel, renameVision, renameInitiative, moveVision, moveVisionBy, moveInitiative, moveInitiativeBy, moveItem, moveItemBy, setItemLane, insertLane, removeLane, moveLane, setItemDates, addDependency, removeDependency, waitsOn, companyIssues, computeIssues, formatShort, insertItem,
  isSpacePath, itemTitle, parse, parseSpace, openBefore, replaceLines, setBlocked, setDone, setDoneWithBefore, setFixed, shiftItem,
  setAudience, splitCompanyId, teamIdFor, docToday, type DateMove, type DateLogNotes, describeDateChange, findDateMoves, findNewItems, findNewlyDone, logDateChanges, mergeDateMoves, whatWaitsOn, findNewlyFinishedGoals, goalFinished, setVisionArchived,
} from '@gantt/core';
import { ArchiveAsk, DoneAsk, LogAsk } from './LogAsk';
import { Chart } from './Chart';
import { computeLayout, defaultView, phaseRows, screenScale, setAllGroups, setBoard, setZoom, toggleGroup, ZOOMS, type ViewState, type Zoom } from './layout';
import { ViewSwitch } from './ViewSwitch';
import { Board } from './Board';
import { buildBoard } from './overview';
import type { PlanFile, Platform, SaveMeta, Settings } from './platform';
import { applyTheme, themeFor } from './theme';
import { Icon } from './icons';
import { CommentBox } from './CommentBox';
import { deleteNote } from './PhaseActions';
import { ItemToolbar } from './ItemToolbar';
import { PlanTitle } from './PlanTitle';
import { AskBar, type Proposal } from './AskBar';
import { Inspector } from './Inspector';
import { PhaseUpdates } from './PhaseUpdates';
import { MoreMenu, ViewMenu } from './ViewMenu';
import { PhaseActions } from './PhaseActions';
import { freshGroups, groupsConflict, loadView, saveView, snapshotView, withSaved } from './viewMemory';
import { IssuesPanel } from './panels/IssuesPanel';
import { HistoryPanel } from './panels/HistoryPanel';
import { DateLog } from './panels/DateLog';
import { ExportDialog } from './panels/ExportDialog';
import { healthIssues, healthOf } from './health';
import { CustomiseDialog, type CustomiseTab } from './panels/CustomiseDialog';
import { NewPlanDialog } from './panels/NewPlanDialog';
import { CompanyPanel } from './panels/CompanyPanel';
import { Presentation } from './Presentation';
import { Welcome } from './Welcome';
import { Updates } from './Updates';
import { AgentButton, ClaudeChip, ClaudeSetupDialog } from './ClaudeSetup';
import { LogPage, QuickLog } from './pages/LogPage';
import { installTips } from './tips';
import { TeamPage } from './pages/TeamPage';
import { ReportPage } from './pages/ReportPage';
import { meIn } from './pages/people';
import { readTeam } from '@gantt/core';

/** The plan's pages: the chart, the work log (with the weekly reports, each opening over it), and the team. */
type Page = 'chart' | 'log' | 'reports' | 'team';
const PAGES: Array<{ key: Page; name: string }> = [
  { key: 'chart', name: 'Chart' }, { key: 'log', name: 'Log' }, { key: 'reports', name: 'Reports' }, { key: 'team', name: 'Team' },
];

/** Side panels beside the chart. Details for the selection open there too, when nothing else is open. */
type Side = null | 'health' | 'history' | 'company';
type Modal = null | 'customise' | 'share' | 'share-selection' | 'new' | 'present' | 'claude';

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
  /** True until the plan from the link (or the last one open) has loaded, so the start page doesn't flash first. */
  const [restoring, setRestoring] = useState(true);
  const [text, setText] = useState('');
  const textRef = useRef('');
  textRef.current = text;
  const [teams, setTeams] = useState<TeamState[]>([]);
  const teamsRef = useRef<TeamState[]>([]);
  teamsRef.current = teams;
  /** The company view to go back to after drilling into a team's plan. */
  const [back, setBack] = useState<{ path: string; title: string } | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [prefersDark, setPrefersDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const [view, setView] = useState<ViewState>({ zoom: 'month', collapsed: {}, hiddenPhases: {} });
  /** Bigger timelines on big screens. */
  const [scale, setScale] = useState(() => screenScale(innerWidth, innerHeight));
  useEffect(() => {
    const onResize = () => setScale(screenScale(innerWidth, innerHeight));
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, []);
  /** An item id, "#<initiative>" or "@<vision>". */
  const [selected, setSelected] = useState<string | null>(null);
  /** Phases and launches picked with Cmd/Ctrl+click (for exporting just those). */
  const [multi, setMulti] = useState<string[]>([]);
  const [side, setSide] = useState<Side>(null);
  const [page, setPage] = useState<Page>('chart');
  // A week's update opens over the weekly updates, like a card brought forward: `false` when closed.
  const [updateWeek, setUpdateWeek] = useState<number | undefined | false>(false);
  const openUpdate = (week?: number) => { setUpdateWeek(week); setPage('reports'); };
  // Drafts live on this computer, not in the plan: closing one tells the weeks to look again.
  const [updatesSeen, setUpdatesSeen] = useState(0);
  const closeUpdate = () => { setUpdateWeek(false); setUpdatesSeen((n) => n + 1); };
  const [modal, setModal] = useState<Modal>(null);
  const [customiseTab, setCustomiseTab] = useState<CustomiseTab>('process');
  /** The freeze clicked on the chart, opened in Customise › Timeline. */
  const [freezeFocus, setFreezeFocus] = useState<number | null>(null);
  const [newDescription, setNewDescription] = useState('');
  /** The ⋯ menu, or "What to show" opened from it. */
  const [menu, setMenu] = useState<null | 'more' | 'show'>(null);
  /** Plans open read only (unless editing was left on last time): dragging, adding and renaming wait until editing is on. */
  const [editing, setEditing] = useState(false);
  // Read only is just the chart: Log and Team are for when you're working on the plan.
  useEffect(() => { if (!editing) setPage((p) => (p === 'chart' ? p : 'chart')); }, [editing, page]);
  const [allDeps, setAllDeps] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  /** Dates that just moved: the person is asked whether to log them to share. */
  const [toLog, setToLog] = useState<{ path: string; moves: DateMove[] } | null>(null);
  /** Phases just marked done in the open plan: the person is offered to log them (or not). */
  const [doneAsk, setDoneAsk] = useState<{ path: string; ids: string[] } | null>(null);
  /** Goals a change finished: asked whether to archive them, after what was done is logged. */
  /** Share opened from a goal: that goal is picked to export on its own. */
  const [shareGoals, setShareGoals] = useState<string[] | undefined>(undefined);
  const [archiveAsk, setArchiveAsk] = useState<{ path: string; ids: string[] } | null>(null);
  /** The log dialog, opened from that offer, filled in for what was done. */
  const [quickLog, setQuickLog] = useState<{ kind: 'delivered'; text: string; about?: string } | null>(null);
  /** Phases made in this session ("path\nid"): setting their first dates isn't a change to log. */
  const created = useRef(new Set<string>());
  /** Adds newly moved dates to the question (one per phase; a phase moved back drops out). */
  const askToLog = useCallback((path: string, moves: DateMove[], open = true) => {
    setToLog((p) => {
      const same = p && p.path === path;
      if (!same && (!open || !moves.length)) return p;
      const merged = same ? mergeDateMoves(p.moves, moves) : moves;
      return merged.length ? { path, moves: merged } : null;
    });
  }, []);
  /** The pointer is over the toast: keep it up until it leaves. */
  const [toastHeld, setToastHeld] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  /** A plan Claude just drafted, with the empty plan it started from (so the draft can be undone). */
  const [draft, setDraft] = useState<{ path: string; template: string } | null>(null);
  const [compare, setCompare] = useState(false);
  const [baseline, setBaseline] = useState<Doc | null>(null);
  const [healthFocus, setHealthFocus] = useState<string | null>(null);
  /** Changes that ⌘Z steps back through (newest last), and what ⌘⇧Z redoes. `after` is the text the change left. */
  const undoStack = useRef<Array<{ path: string; before: string; after: string; message: string }>>([]);
  const redoStack = useRef<Array<{ path: string; before: string; after: string; message: string }>>([]);
  const fileRef = useRef<PlanFile | null>(null);
  fileRef.current = file;

  const isSpace = !!file && isSpacePath(file.path);
  const space = useMemo(() => (isSpace ? parseSpace(text) : null), [isSpace, text]);
  const company: Company | null = useMemo(() => {
    if (!space) return null;
    return buildCompany(space, teams.map((t) => ({ ref: t.ref, doc: t.file ? parse(t.file.text) : null, error: t.error })));
  }, [space, teams]);
  const doc: Doc | null = useMemo(() => (company ? company.doc : file ? parse(text) : null), [company, file, text]);
  /** The other teams' plans, when this plan was opened from the company view: what in them waits on this plan's work. */
  const otherPlans = useMemo(() => teams.flatMap((t) => (t.file ? [{ team: t.ref.id, name: t.ref.name, path: t.file.path, doc: parse(t.file.text) }] : [])), [teams]);
  const waitersOf = useCallback((id: string) => {
    if (!doc || company) return [];
    const self = otherPlans.find((p) => p.path === file?.path)?.team;
    return whatWaitsOn(doc, id, otherPlans, self);
  }, [doc, company, otherPlans, file?.path]);
  /** A Delete key press on something others wait on: it is deleted only if pressed again soon after. */
  const pendingDelete = useRef<{ id: string; at: number } | null>(null);
  const issues = useMemo(() => (company ? companyIssues(company) : doc ? computeIssues(doc) : []), [company, doc]);
  const theme = useMemo(() => themeFor({ ...settings?.brand, ...doc?.brand }, settings?.theme ?? 'system', prefersDark), [doc?.brand, settings, prefersDark]);
  /** Company view: each plan's goals together, under the plan's name. */
  const sections = useMemo(() => company?.plans.map((p) => ({ id: p.team, title: p.name, visionIds: p.visionIds })), [company]);
  const baseLayout = useMemo(() => (doc ? computeLayout(doc, { ...view, editable: !!view.editable && editing, scale, sections }, issues) : null), [doc, view, issues, scale, sections, editing]);
  // Hovering where a line could be added: the chart is laid out as if it were there, so the work below moves down.
  const [laneHint, setLaneHint] = useState<{ initiativeId: string; at: number } | null>(null);
  // Dragging a line up or down: the chart is laid out with it in its new place while the pointer is down.
  const [laneDrag, setLaneDrag] = useState<{ initiativeId: string; from: number; to: number } | null>(null);
  const hintLayout = useMemo(() => {
    const hint = laneDrag ?? laneHint;
    if (!doc || !baseLayout || !hint) return null;
    const info = baseLayout.rows.find((r) => r.kind === 'initiative' && r.initiativeId === hint.initiativeId)?.lanes;
    if (!info) return null;
    try {
      const placed = new Map(Object.entries(info.placed));
      const text = 'from' in hint ? moveLane(doc, hint.initiativeId, hint.from, hint.to, placed, info.count) : insertLane(doc, hint.initiativeId, hint.at, placed, info.count);
      return computeLayout(parse(text), { ...view, editable: !!view.editable && editing, scale, sections }, issues);
    } catch { return null; }
  }, [doc, baseLayout, laneHint, laneDrag, view, issues, scale, sections, editing]);
  const layout = hintLayout ?? baseLayout;
  const board = useMemo(() => (doc && view.board ? buildBoard(doc, issues, view.board, docToday(doc), view.reach) : null), [doc, view.board, view.reach, issues]);
  /** New dates being tried in a phase's card: outlined on the chart until they're saved or dropped. */
  const [datePreview, setDatePreview] = useState<string | null>(null);
  const ghost = useMemo(() => (proposal ? parse(proposal.text) : datePreview ? parse(datePreview) : null), [proposal, datePreview]);
  const connected = settings?.claude.state === 'ready';
  // The browser tab shows the plan's name, and follows a rename.
  useEffect(() => { if (doc?.title) document.title = doc.title; }, [doc?.title]);
  useEffect(() => installTips(), []);

  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setPrefersDark(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  useEffect(() => { platform.getSettings().then((s) => { setSettings(s); if (s.readOnly === false) setEditing(true); }); }, [platform]);
  /** "Read only" on or off, remembered for next time. */
  const setReadOnly = useCallback((readOnly: boolean) => {
    setEditing(!readOnly);
    void platform.setSettings({ readOnly }).then(setSettings);
  }, [platform]);

  // Logo: the plan's own, else the default from settings.
  useEffect(() => {
    let live = true;
    if (file && doc?.brand.logo) platform.resolveAsset(file.path, doc.brand.logo).then((u) => live && setLogo(u));
    else setLogo(settings?.logo ?? null);
    return () => { live = false; };
  }, [file, doc?.brand.logo, settings?.logo, platform]);

  // Once the plan (in the company view, every team's plan) has loaded, check the remembered open and closed goals
  // still fit it. If one names a goal that's gone, forget them all and start remembering from scratch.
  const groupsChecked = useRef<string | null>(null);
  useEffect(() => {
    if (!file || !doc || groupsChecked.current === file.path) return;
    if (space && (teams.length !== space.teams.length || teams.some((t) => !t.file))) return;
    groupsChecked.current = file.path;
    const ids = [...doc.visions.map((v) => v.id), ...(sections ?? []).map((x) => `plan:${x.id}`)];
    setView((v) => (groupsConflict(v.collapsed, ids) ? freshGroups(v) : v));
  }, [file, doc, space, teams, sections]);

  // Remember how this plan is being looked at, so a refresh or a restart opens it the same way.
  useEffect(() => {
    if (file) saveView(file.path, view, { allDeps, compare, page });
  }, [file?.path, view, allDeps, compare, page]); // eslint-disable-line react-hooks/exhaustive-deps

  // Comparing with a baseline: load the most recent version marked as one.
  useEffect(() => {
    if (!compare || !file || isSpace) { setBaseline(null); return; }
    let live = true;
    platform.history(file.path).then((h) => {
      const b = h.find((r) => r.baseline);
      if (!live) return;
      if (b) setBaseline(parse(b.text));
      else { setCompare(false); setToast({ message: 'No baseline yet. In History, pick a version and choose “Mark as baseline”.' }); }
    }).catch(() => {});
    return () => { live = false; };
  }, [compare, file?.path, isSpace, platform]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useCallback((f: PlanFile, opts: { back?: { path: string; title: string }; focusInitiative?: string } = {}) => {
    const spaceFile = isSpacePath(f.path);
    setFile(f);
    setText(f.text);
    setTeams([]);
    setBack(opts.back ?? null);
    setProposal(null);
    undoStack.current = [];
    redoStack.current = [];
    // Open the plan the way it was last looked at (zoom, open groups, filters…).
    const saved = loadView(f.path);
    setAllDeps(!!saved.allDeps);
    setCompare(!spaceFile && !!saved.compare);
    // Back on the page it was left on (chart, log, update or team); the company view only has the chart.
    setPage(!spaceFile && !opts.focusInitiative && PAGES.some((p) => p.key === saved.page) ? (saved.page as Page) : saved.page === 'update' ? 'reports' : 'chart');
    // Goals open and closed as they were left; with nothing remembered, they start collapsed.
    groupsChecked.current = null;
    if (spaceFile) setView(withSaved({ zoom: 'month', collapsed: {}, collapseByDefault: true, hiddenPhases: {}, company: true }, saved));
    else {
      const d = parse(f.text);
      const v = { ...defaultView(d), editable: true };
      // Drilling down from the company view: show only the vision holding that initiative.
      const focus = opts.focusInitiative && d.initiatives.find((i) => i.id === opts.focusInitiative);
      if (focus) for (const vis of d.visions) v.collapsed[vis.id] = vis.id !== focus.visionId;
      // Drilling down opens just the one goal (and isn't remembered over what was left before).
      if (focus) groupsChecked.current = f.path;
      setView(focus ? { ...withSaved(v, { ...saved, collapsed: undefined, collapseByDefault: undefined }), collapsed: v.collapsed } : withSaved(v, saved));
    }
    // Opened from a shared link (the hosted version): the page and view it was shared from, over whatever was saved here.
    const linked = platform.linkedView?.();
    if (linked) {
      // Goals and plans' headings open and closed exactly as the sender had them, not mixed with what was left open
      // here. (An older link that names only a zoom leaves them as they were.)
      const groups = linked.collapseByDefault === undefined ? {} : { collapsed: linked.collapsed ?? {}, collapseByDefault: linked.collapseByDefault, foldSections: linked.foldSections };
      setView((v) => ({ ...withSaved(v, linked), board: linked.board, ...groups }));
      if (linked.allDeps !== undefined) setAllDeps(linked.allDeps);
      if (!spaceFile && linked.compare !== undefined) setCompare(linked.compare);
      // Log and Team are pages for working on the plan: a link to one opens it ready to edit.
      if (!spaceFile && (linked.page === 'log' || linked.page === 'reports' || linked.page === 'team')) { setPage(linked.page); setEditing(true); }
      // A link to a week's report opens it over Log › Reports.
      else if (!spaceFile && linked.page === 'report') { setUpdateWeek(linked.week); setPage('reports'); setEditing(true); }
      else if (linked.page) setPage('chart');
    }
    setSelected(null);
    setSide(null);
    setModal(null);
    if (!spaceFile) platform.watch(f.path);
    platform.showing?.(f.path);
    document.title = (isSpacePath(f.path) ? parseSpace(f.text).title : parse(f.text).title) ?? f.name.replace(/\.(roadmap|plan|planspace|gantt|ganttspace)$/i, '');
  }, [platform]);

  const goHome = useCallback(() => {
    setFile(null);
    setText('');
    setTeams([]);
    setBack(null);
    setSelected(null);
    setSide(null);
    setModal(null);
    setProposal(null);
    platform.watch(null);
    platform.showing?.(null);
    document.title = 'Roadmap';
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
    platform.restore().then((f) => { if (f) open(f); }).catch(() => {}).finally(() => setRestoring(false));
  }, [platform, open]);

  useEffect(() => platform.onExternalChange((f) => {
    if (f.path === fileRef.current?.path) { setText((cur) => (cur === f.text ? cur : f.text)); setProposal(null); }
    else setTeams((ts) => ts.map((t) => (t.file?.path === f.path ? { ...t, file: f } : t)));
    setToast({ message: platform.kind === 'desktop' ? `Updated from ${f.name} on disk` : `${f.name} was just changed by someone else; showing their version` });
  }), [platform]);

  const startSpace = useCallback(async () => {
    const f = await platform.createSpace();
    if (f) open(f);
  }, [platform, open]);

  const startNew = useCallback((description = '') => { setNewDescription(description); setModal('new'); }, []);

  useEffect(() => platform.onCommand((cmd) => {
    if (cmd.kind === 'open') open(cmd.file);
    else if (cmd.kind === 'new') startNew('');
    else if (cmd.kind === 'new-space') void startSpace();
    else if (cmd.kind === 'present') setModal((m) => (m === 'present' ? null : 'present'));
    else if (cmd.kind === 'export') setModal('share');
    else if (cmd.kind === 'undo' || cmd.kind === 'redo') {
      // From the Edit menu: a text field being typed in gets its own undo; otherwise the plan does.
      const el = document.activeElement as HTMLElement | null;
      if (el?.closest('input, textarea, [contenteditable]')) document.execCommand(cmd.kind);
      else if (fileRef.current) void (cmd.kind === 'undo' ? undoRef.current() : redoRef.current());
    }
  }), [platform, open, startSpace, startNew]);

  /** Every change goes through here: it's saved to its file and recorded in that file's history. */
  const saveTo = useCallback(async (path: string, next: string, prev: string, meta: SaveMeta, undoable = true) => {
    if (next === prev) return;
    // Dates that moved: ask whether to log them. Not after a History revert (going back to an old version isn't
    // news), and not for a phase made in this session, whose dates are still being set.
    for (const id of findNewItems(prev, next)) created.current.add(`${path}\n${id}`);
    const moves = findDateMoves(prev, next).filter((m) => !created.current.has(`${path}\n${m.id}`));
    askToLog(path, moves, meta.source !== 'revert');
    if (meta.source !== 'revert' && meta.source !== 'log' && path === fileRef.current?.path && !isSpacePath(path)) {
      const done = findNewlyDone(prev, next);
      if (done.length) setDoneAsk((p) => ({ path, ids: [...new Set([...(p?.path === path ? p.ids : []), ...done])] }));
      const finished = findNewlyFinishedGoals(prev, next);
      if (finished.length) setArchiveAsk((p) => ({ path, ids: [...new Set([...(p?.path === path ? p.ids : []), ...finished])] }));
    }
    if (path === fileRef.current?.path) setText(next);
    else setTeams((ts) => ts.map((t) => (t.file?.path === path ? { ...t, file: { ...t.file, text: next } } : t)));
    setProposal(null);
    if (undoable) {
      undoStack.current = [...undoStack.current.slice(-99), { path, before: prev, after: next, message: meta.message }];
      redoStack.current = [];
    }
    await platform.saveFile(path, next, meta);
    setToast(undoable ? { message: meta.message, undo: { path, text: prev } } : { message: meta.message });
  }, [platform, askToLog]);

  const commit = useCallback((next: string, meta: SaveMeta, undoable = true) => {
    if (!file) return Promise.resolve();
    return saveTo(file.path, next, text, meta, undoable);
  }, [file, text, saveTo]);

  /** A change made by touching the plan (side panel, chart), then what to select once it's saved. */
  const change = useCallback((next: string, message: string, select?: (d: Doc) => string | null) => {
    void commit(next, { author: 'you', source: 'chart', message });
    if (!select) return;
    const d = parse(next);
    const id = select(d);
    setSelected(id);
    // Whatever gets selected is shown: open the goal it sits in.
    openGoalOf(d, id);
  }, [commit]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Open the goal an item, initiative (`#id`) or goal (`@id`) sits in, so selecting it actually shows it. */
  const openGoalOf = (d: Doc, id: string | null) => {
    const vision = id?.startsWith('#') ? d.initiatives.find((i) => i.id === id.slice(1))?.visionId : id?.startsWith('@') ? id.slice(1) : id ? d.itemById.get(id)?.visionId : undefined;
    if (vision) setView((v) => (v.collapsed[vision] === false ? v : { ...v, collapsed: { ...v.collapsed, [vision]: false } }));
  };

  /** The text a file has right now (the open plan, or a team plan in the company view). */
  const currentText = useCallback((path: string): string | undefined => (path === fileRef.current?.path ? textRef.current : teamsRef.current.find((t) => t.file?.path === path)?.file?.text), []);
  const writeBack = useCallback(async (path: string, t: string, message: string) => {
    // Undoing a move that is waiting to be logged takes it out of the question.
    const was = currentText(path);
    if (was !== undefined) askToLog(path, findDateMoves(was, t), false);
    if (path === fileRef.current?.path) setText(t);
    else setTeams((ts) => ts.map((x) => (x.file?.path === path ? { ...x, file: { ...x.file, text: t } } : x)));
    setProposal(null);
    await platform.saveFile(path, t, { author: 'you', source: 'undo', message });
  }, [platform, currentText, askToLog]);
  // Another plan opened: the question was about the one before.
  useEffect(() => { setToLog(null); setDoneAsk(null); setQuickLog(null); }, [file?.path]);

  /** ⌘Z: step back one change. Skips changes whose file has since changed some other way (an editor, a git pull). */
  const undo = useCallback(async () => {
    for (;;) {
      const step = undoStack.current.pop();
      if (!step) { setToast({ message: 'Nothing to undo' }); return; }
      if (currentText(step.path) !== step.after) continue;
      redoStack.current.push(step);
      await writeBack(step.path, step.before, `Undid: ${step.message}`);
      setToast({ message: `Undid: ${step.message}` });
      return;
    }
  }, [currentText, writeBack]);

  /** ⌘⇧Z: put back what ⌘Z took away. */
  const redo = useCallback(async () => {
    for (;;) {
      const step = redoStack.current.pop();
      if (!step) { setToast({ message: 'Nothing to redo' }); return; }
      if (currentText(step.path) !== step.before) continue;
      undoStack.current.push(step);
      await writeBack(step.path, step.after, `Redid: ${step.message}`);
      setToast({ message: `Redid: ${step.message}` });
      return;
    }
  }, [currentText, writeBack]);

  useEffect(() => {
    if (!toast || toastHeld) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 5000 : 3000);
    return () => clearTimeout(t);
  }, [toast, toastHeld]);

  const applyProposal = useCallback(() => {
    if (!proposal || !file) return;
    void saveTo(file.path, proposal.text, text, { author: proposal.author, source: proposal.source, message: proposal.title });
  }, [proposal, file, text, saveTo]);

  const propose = useCallback((p: Proposal) => {
    if (settings?.claudeApply === 'auto' && p.source === 'comment' && file) void saveTo(file.path, p.text, text, { author: p.author, source: p.source, message: p.title });
    else setProposal(p);
  }, [settings?.claudeApply, file, text, saveTo]);

  /** Deletes a phase, an initiative (with its phases) or a goal (with everything in it). */
  const removeSelected = useCallback((id: string) => {
    if (!doc || !file) return;
    try {
      if (id.startsWith('@')) {
        const v = doc.visions.find((x) => x.id === id.slice(1));
        if (!v || v.line < 0 || !/^\s*#\s/.test(doc.lines[v.line] ?? '')) return;
        void commit(deleteVision(doc, v.id), { author: 'you', source: 'chart', message: `Deleted ${v.title}` });
      } else if (id.startsWith('#')) {
        const ini = doc.initiatives.find((x) => x.id === id.slice(1));
        if (!ini) return;
        void commit(deleteInitiative(doc, ini.id), { author: 'you', source: 'chart', message: `Deleted ${ini.title}${ini.items.length ? ` and its ${ini.items.length} phase${ini.items.length === 1 ? '' : 's'}` : ''}` });
      } else {
        const it = doc.itemById.get(id);
        if (!it) return;
        void commit(deleteItem(doc, it.id), { author: 'you', source: 'chart', message: `Deleted ${itemTitle(doc, it)}` });
        setSelected(`#${it.initiativeId}`);
        return;
      }
      setSelected(null);
    } catch (err) {
      setToast({ message: (err as Error).message });
    }
  }, [doc, file, commit]);

  const undoRef = useRef(undo);
  undoRef.current = undo;
  const redoRef = useRef(redo);
  redoRef.current = redo;

  const openCustomise = useCallback((tab: CustomiseTab = 'process', freeze: number | null = null) => { setCustomiseTab(tab); setFreezeFocus(freeze); setModal('customise'); setMenu(null); }, []);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // ⌘Z / Ctrl+Z undoes the last change to the plan; ⌘⇧Z / Ctrl+Y redoes it. In a text field they edit the text.
      const mod = e.metaKey || e.ctrlKey;
      const undoKey = mod && !e.altKey && e.key.toLowerCase() === 'z' && !e.shiftKey;
      const redoKey = mod && !e.altKey && ((e.key.toLowerCase() === 'z' && e.shiftKey) || (e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'y'));
      if ((undoKey || redoKey) && !target.closest('input, textarea, [contenteditable]') && fileRef.current && !(modal && modal !== 'customise')) {
        e.preventDefault();
        void (undoKey ? undo() : redo());
        return;
      }
      if (target.closest('input, textarea, select, [contenteditable]')) {
        if (e.key === 'Escape' && target.id === 'ask-input') target.blur();
        return;
      }
      if (modal && modal !== 'present') { if (e.key === 'Escape') setModal(null); return; }
      if (e.key === 'Escape') {
        if (toast) setToast(null);
        else if (proposal) setProposal(null);
        else if (selected) setSelected(null);
        else if (side) setSide(null);
        return;
      }
      // ⌥↑ / ⌥↓ moves the selected goal or initiative up or down.
      if (doc && e.altKey && !e.metaKey && !e.ctrlKey && !modal && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && selected && (/^[@#]/.test(selected) || phaseRows(view.zoom)) && editing && file && !isSpacePath(file.path)) {
        e.preventDefault();
        const dir = e.key === 'ArrowUp' ? -1 : 1;
        const word = dir < 0 ? 'up' : 'down';
        if (selected.startsWith('@')) {
          const v = doc.visions.find((x) => x.id === selected.slice(1));
          const next = v && moveVisionBy(doc, v.id, dir);
          if (v && next) void commit(next, { author: 'you', source: 'chart', message: `Moved ${v.title} ${word}` });
        } else if (selected.startsWith('#')) {
          const ini = doc.initiatives.find((x) => x.id === selected.slice(1));
          const next = ini && moveInitiativeBy(doc, ini.id, dir);
          if (ini && next) void commit(next, { author: 'you', source: 'chart', message: `Moved ${ini.title} ${word}` });
        } else {
          const it = doc.itemById.get(selected);
          const r = it && moveItemBy(doc, it.id, dir);
          if (it && r) { setSelected(r.id); void commit(r.text, { author: 'you', source: 'chart', message: `Moved ${itemTitle(doc, it)} ${word}` }); }
        }
        return;
      }
      if (!doc || e.metaKey || e.ctrlKey || e.altKey || modal) return;
      // Backspace / Delete removes what's selected (⌘Z brings it back).
      if ((e.key === 'Backspace' || e.key === 'Delete') && selected && editing && file && !isSpacePath(file.path)) {
        e.preventDefault();
        // Something waits on it: say what first, and delete only when pressed again.
        const it = doc.itemById.get(selected);
        const waiting = it ? waitersOf(it.id) : [];
        const p = pendingDelete.current;
        if (it && waiting.length && !(p && p.id === it.id && Date.now() - p.at < 8000)) {
          pendingDelete.current = { id: it.id, at: Date.now() };
          setToast({ message: `Delete ${itemTitle(doc, it)}?${deleteNote(waiting)} Press ${e.key} again to delete it.` });
          return;
        }
        pendingDelete.current = null;
        removeSelected(selected);
        return;
      }
      const z: Record<string, Zoom> = { w: 'week', m: 'month', q: 'quarter' };
      if (z[e.key]) setView((v) => setZoom(v, z[e.key]!));
      // [ and ] move the detail slider: finer, or wider.
      if (e.key === '[' || e.key === ']') setView((v) => setZoom(v, ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(v.zoom) + (e.key === '[' ? -1 : 1)))]!));
      if (e.key === 'h') setView((v) => setBoard(v, 'high'));
      if (e.key === 'e') setView((v) => setBoard(v, 'external'));
      if (e.key === 'd') setView((v) => ({ ...v, showDone: !v.showDone }));
      if (e.key === 'p') setModal('present');
      if (e.key === '/') { const el = document.getElementById('ask-input'); if (el) { e.preventDefault(); el.focus(); } }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, file, commit, modal, proposal, selected, side, undo, redo, toast, removeSelected, view.zoom, waitersOf, editing]);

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
    if (restoring) {
      return <div className="loading-screen" role="status" aria-label="Opening the plan"><span className="spinner" /></div>;
    }
    return (
      <>
        <Welcome platform={platform} connected={connected} onOpen={(f) => open(f)} onNew={startNew} onNewSpace={startSpace}
          claudeChip={settings && !connected ? <ClaudeChip onClick={() => setModal('claude')} /> : null} />
        {modal === 'new' && (
          <NewPlanDialog platform={platform} brand={settings?.brand} description={newDescription} connected={connected} onClose={() => setModal(null)}
            onCreated={(f, d) => { open(f); if (d) setDraft({ path: f.path, template: d.template }); }} />
        )}
        {modal === 'claude' && settings && <ClaudeSetupDialog platform={platform} settings={settings} onSettings={setSettings} onClose={() => setModal(null)} />}
      </>
    );
  }

  // One count everywhere (health.ts): errors and warnings; "still open" notes and logged date changes never count.
  // A clash between teams is shown to both teams, but counted once.
  const attention = healthIssues(issues).filter((i) => !i.causeOf);
  const problems = company?.problems.length ?? 0;
  const problemErrors = company?.problems.filter((p) => p.severity !== 'warning').length ?? 0;
  const errors = healthOf(attention, problemErrors, problems - problemErrors).errors;
  const teamName = (id: string) => company?.teamNames.get(id) ?? id;

  /** Comment box and quick actions for one item of a team's plan, in the company view's cards. */
  const itemActions = (target: { doc: Doc; path: string; text: string; localId: string; teamId?: string }) => {
    const it = target.doc.itemById.get(target.localId);
    if (!it) return null;
    const save = (next: string, meta: SaveMeta) => saveTo(target.path, next, target.text, meta);
    const ini = target.doc.initiatives.find((i) => i.id === it.initiativeId);
    return (
      <ItemToolbar
        key={`${target.path}:${target.localId}`}
        done={it.done} agreed={it.fixed} initiative={ini?.title ?? 'This initiative'} blockedReason={ini?.blocked?.reason}
        openBefore={openBefore(target.doc, it.id).map((b) => itemTitle(target.doc, b))}
        onDoneAll={() => {
          const n = openBefore(target.doc, it.id).length;
          void save(setDoneWithBefore(target.doc, it.id), { author: 'you', source: 'chart', message: `${itemTitle(target.doc, it)} marked done, with ${n} thing${n === 1 ? '' : 's'} before it` });
        }}
        onDone={() => void save(setDone(target.doc, it.id, !it.done), { author: 'you', source: 'chart', message: `${itemTitle(target.doc, it)} marked ${it.done ? 'open' : 'done'}` })}
        onAgreed={() => save(setFixed(target.doc, it.id, !it.fixed), { author: 'you', source: 'chart', message: `${itemTitle(target.doc, it)} is now ${it.fixed ? 'a goal that may move' : 'agreed by all stakeholders'}` })}
        onBlock={(reason) => ini && save(setBlocked(target.doc, ini.id, reason), {
          author: 'you', source: 'chart',
          message: reason === null ? `${ini.title} is no longer blocked` : `${ini.title} marked blocked${reason ? `: ${reason}` : ''}`,
        })}
        comment={connected && (
          <CommentBox
            placeholder={`What changed? e.g. "Apple needs 2 more weeks"`}
            onSend={async (msg, onProgress) => {
              const res = await platform.askClaude({ path: target.path, text: target.text, instruction: msg, focus: { itemId: target.localId }, mode: 'edit' }, onProgress);
              if (res.ok && res.text) await save(res.text, { author: 'claude', source: 'comment', message: `${res.summary}` });
              return res;
            }}
          />
        )}
        extra={target.teamId && (
          <button className="pc-icon" data-tip={`Open the ${teamName(target.teamId)} plan`} aria-label={`Open the ${teamName(target.teamId)} plan`} onClick={() => openTeam(target.teamId!, it.initiativeId)}>
            <Icon name="right" size={16} strokeWidth={1.6} />
          </button>
        )}
      />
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
          {connected && <CommentBox
            key={id}
            placeholder={`Comment, e.g. "Push this to Q2"`}
            onSend={async (msg, onProgress) => {
              const res = await platform.askClaude({ path: f.path, text: f.text, instruction: msg, focus: { initiativeId: origin.id }, mode: 'edit' }, onProgress);
              if (res.ok && res.text) await saveTo(f.path, res.text, f.text, { author: 'claude', source: 'comment', message: `${teamName(origin.team)}: ${res.summary}` });
              return res;
            }}
          />}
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

  /** The company date log takes a line out of the company plan: take it out of the team's plan it came from. */
  const removeCompanyDateChange = (next: string, message: string) => {
    if (!company) return;
    const was = company.text.split('\n');
    const now = next.split('\n');
    const o = company.dateChangeOrigin.get(was.findIndex((l, i) => l !== now[i]));
    const f = o && teams.find((x) => x.ref.id === o.team)?.file;
    if (o && f) void saveTo(f.path, replaceLines(f.text, new Map([[o.line, null]])), f.text, { author: 'you', source: 'chart', message: `${teamName(o.team)}: ${message}` });
  };

  const addTeams = async () => {
    let picked: Awaited<ReturnType<Platform['pickPlans']>>;
    try { picked = await platform.pickPlans(file.path); } catch (e) { setToast({ message: (e as Error).message }); return; }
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

  const onMoveVision = (id: string, beforeId: string | null) => {
    const v = doc.visions.find((x) => x.id === id);
    if (!v) return;
    const next = moveVision(doc, id, beforeId);
    if (next !== doc.text) change(next, `Moved ${v.title}`, () => `@${id}`);
  };

  const onMoveInitiative = (id: string, visionId: string, beforeId: string | null) => {
    const ini = doc.initiatives.find((x) => x.id === id);
    const v = doc.visions.find((x) => x.id === visionId);
    if (!ini || !v) return;
    const next = moveInitiative(doc, id, visionId, beforeId);
    if (next === doc.text) return;
    if (v.id !== ini.visionId) setView((s) => ({ ...s, collapsed: { ...s.collapsed, [v.id]: false } }));
    change(next, v.id === ini.visionId ? `Moved ${ini.title}` : `Moved ${ini.title} to ${v.title}`,
      (d) => { const x = d.initiatives.find((i) => i.title === ini.title && i.visionId === visionId); return x ? `#${x.id}` : null; });
  };

  /**
   * Dragged on the chart: new dates for this phase only (what waits on it stays where it is, and the plan flags any clash),
   * and/or another line or initiative.
   */
  const onMove = (id: string, ds: number, de: number, place?: { initiativeId: string; lane?: number; before?: string | null }, join?: { from: string; to: string }) => {
    const it = doc.itemById.get(id);
    if (!it) return;
    const name = itemTitle(doc, it);
    let text = ds || de ? setItemDates(doc, id, it.start + ds, it.end + de) : doc.text;
    let at = id;
    const said: string[] = [];
    if (ds || de) said.push(ds === 0 ? `now ends ${formatShort(it.end + de)}` : de === 0 ? `now starts ${formatShort(it.start + ds)}` : `moved to ${formatShort(it.start + ds)}`);
    if (place?.lane) {
      let d = parse(text);
      const ini = d.initiatives.find((i) => i.id === place.initiativeId);
      if (place.initiativeId !== it.initiativeId) {
        const r = moveItem(d, id, place.initiativeId);
        text = r.text; at = r.id; d = parse(text);
        said.push(`moved to ${ini?.title ?? 'another initiative'}, line ${place.lane}`);
      } else said.push(`on line ${place.lane}`);
      text = setItemLane(d, at, place.lane);
    } else if (place) {
      // Weeks: a new place in the order of phases.
      const d = parse(text);
      const ini = d.initiatives.find((i) => i.id === place.initiativeId);
      const r = moveItem(d, id, place.initiativeId, place.before ?? null);
      if (r.text !== text) {
        text = r.text; at = r.id;
        said.push(place.initiativeId !== it.initiativeId ? `moved to ${ini?.title ?? 'another initiative'}` : 'moved in the order');
      }
    }
    // Dropped so it meets its neighbour on the line: the later one now waits on the earlier.
    if (join && text !== doc.text) {
      const a = doc.itemById.get(join.from), b = doc.itemById.get(join.to);
      const d = parse(text);
      const from = a && d.items.find((x) => x.line === a.line), to = b && d.items.find((x) => x.line === b.line);
      if (a && b && from && to && !to.after.includes(from.id) && !waitsOn(d, from.id, to.id)) {
        text = addDependency(d, to.id, from.id, { push: false });
        said.push(join.from === id ? `now needed by ${itemTitle(doc, b)}` : `now waits on ${itemTitle(doc, a)}`);
      }
    }
    if (text === doc.text) return;
    change(text, `${name} ${said.join(' · ')}`, (d) => (join && !place ? d.items.find((x) => x.line === it.line)?.id ?? at : at));
  };
  /** A line added to an initiative, or an empty one taken away: every phase keeps the line it is drawn on. */
  const onRelane = (initiativeId: string, kind: 'add' | 'remove' | 'move', at: number, to = at) => {
    setLaneHint(null);
    setLaneDrag(null);
    const ini = doc.initiatives.find((i) => i.id === initiativeId);
    const info = baseLayout?.rows.find((r) => r.kind === 'initiative' && r.initiativeId === initiativeId)?.lanes;
    if (!ini || !info) return;
    const placed = new Map(Object.entries(info.placed));
    try {
      if (kind === 'move') {
        if (to === at || to < 0 || to >= info.count) return;
        change(moveLane(doc, initiativeId, at, to, placed, info.count), `${ini.title}: moved line ${at + 1} to ${to + 1}`);
        return;
      }
      const text = kind === 'add' ? insertLane(doc, initiativeId, at, placed, info.count) : removeLane(doc, initiativeId, at, placed, info.count);
      change(text, kind === 'add' ? `${ini.title}: added a line` : `${ini.title}: removed line ${at + 1}`);
    } catch { /* a line with work on it stays */ }
  };
  /** The seam between two joined phases dragged: the earlier one ends, and the later one starts, `days` later. */
  const onMoveSeam = (from: string, to: string, days: number) => {
    const a = doc.itemById.get(from), b = doc.itemById.get(to);
    if (!a || !b || !days) return;
    let text = setItemDates(doc, from, a.start, a.end + days);
    const d = parse(text);
    const b2 = d.items.find((x) => x.line === b.line);
    if (!b2) return;
    text = setItemDates(d, b2.id, b.start + days, b.end);
    change(text, `${itemTitle(doc, a)} now ends ${formatShort(a.end + days)} · ${itemTitle(doc, b)} starts ${formatShort(b.start + days)}`);
  };
  const onMovePhase = (id: string, initiativeId: string, beforeId: string | null) => {
    const it = doc.itemById.get(id);
    const ini = doc.initiatives.find((i) => i.id === initiativeId);
    if (!it || !ini) return;
    const r = moveItem(doc, id, initiativeId, beforeId);
    if (r.text === doc.text) return;
    if (ini.visionId) setView((v) => ({ ...v, collapsed: { ...v.collapsed, [ini.visionId]: false } }));
    change(r.text, ini.id === it.initiativeId ? `Moved ${itemTitle(doc, it)}` : `Moved ${itemTitle(doc, it)} to ${ini.title}`, () => r.id);
  };

  const onRenamePhase = (id: string, label: string | null) => {
    const it = doc.itemById.get(id);
    if (!it) return;
    const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
    const ph = doc.phaseById.get(it.phase);
    change(setItemLabel(doc, id, label), label ? `Renamed to ${label}` : `${ini?.title ?? ''} ${ph?.name.toLowerCase() ?? ''} has no name of its own now`.trim(),
      (d) => d.items.find((x) => x.line === it.line)?.id ?? null);
  };
  const onRename = (kind: 'vision' | 'initiative', id: string, title: string) => {
    try {
      if (kind === 'vision') {
        const v = doc.visions.find((x) => x.id === id);
        if (!v) return;
        const sel = selected === `@${id}`;
        change(renameVision(doc, id, title), `Renamed ${v.title} to ${title}`, sel ? (d) => { const x = d.visions.find((y) => y.line === v.line); return x ? `@${x.id}` : null; } : undefined);
      } else {
        const ini = doc.initiatives.find((x) => x.id === id);
        if (!ini) return;
        const sel = selected === `#${id}`;
        change(renameInitiative(doc, id, title), `Renamed ${ini.title} to ${title}`, sel ? (d) => { const x = d.initiatives.find((y) => y.line === ini.line); return x ? `#${x.id}` : null; } : undefined);
      }
    } catch (err) { setToast({ message: (err as Error).message }); }
  };

  /** Drawn on the chart: `to` waits on `from`. Nothing moves; a clash shows in plan health. */
  const onLink = (from: string, to: string) => {
    const a = doc.itemById.get(from);
    const b = doc.itemById.get(to);
    if (!a || !b) return;
    if (b.after.includes(from)) return;
    if (waitsOn(doc, from, to)) { setToast({ message: `${itemTitle(doc, a)} already waits on ${itemTitle(doc, b)}, so it can't go the other way.` }); return; }
    change(addDependency(doc, to, from, { push: false }), `${itemTitle(doc, b)} now waits on ${itemTitle(doc, a)}`);
  };
  const onUnlink = (from: string, to: string) => {
    const a = doc.itemById.get(from);
    const b = doc.itemById.get(to);
    if (!a || !b) return;
    change(removeDependency(doc, to, from), `${itemTitle(doc, b)} no longer waits on ${itemTitle(doc, a)}`);
  };

  /** Clicked an empty part of an initiative's row: its next phase goes there, on the line that was chosen. */
  const onAddAt = (initiativeId: string, day: Day, phaseId: string, lane?: number) => {
    const ini = doc.initiatives.find((i) => i.id === initiativeId);
    const ph = doc.phaseById.get(phaseId);
    if (!ini || !ph) return;
    const end = ph.style === 'milestone' ? day : day + 20;
    // On a line below the first, it follows only what was put on that line.
    const onLine = (x: { lane?: number }) => !lane || lane <= 1 || x.lane === lane;
    const work = ini.items.filter((x) => !doc.phaseById.get(x.phase)?.anywhere && onLine(x));
    // Added alongside existing work: it runs in parallel (its own lane), not after anything.
    const parallel = work.some((x) => x.start <= end && x.end >= day);
    const prev = work.filter((x) => x.end < day).sort((a, b) => b.end - a.end)[0];
    const r = insertItem(doc, ini.id, { phase: ph.id, start: day, end, lane, after: prev && !ph.anywhere && !parallel ? [prev.id] : [] });
    change(r.text, `Added ${ph.name} to ${ini.title}`, () => r.id);
  };
  const onAddRow = (visionId: string | null) => {
    if (visionId) {
      const r = addInitiative(doc, visionId, 'New initiative');
      setView((v) => ({ ...v, collapsed: { ...v.collapsed, [visionId]: false } }));
      change(r.text, 'Added an initiative', (d) => { const x = d.initiatives.find((i) => i.line === r.line); return x ? `#${x.id}` : null; });
    } else {
      const r = addVision(doc, 'New goal');
      change(r.text, 'Added a goal', (d) => {
        const x = d.visions.find((v) => v.line === r.line);
        if (x) setView((v) => ({ ...v, collapsed: { ...v.collapsed, [x.id]: false } }));
        return x ? `@${x.id}` : null;
      });
    }
    setSide(null);
    setTimeout(() => (document.getElementById('f-ini-title') ?? document.getElementById('f-v-title'))?.focus(), 60);
  };

  const select = (id: string | null) => { setSelected(id); if (id && side !== 'company') setSide(null); };
  // A phase shows a card on the chart with everything in it (tabs); initiatives and goals use the side panel.
  const showInspector = !company && page === 'chart' && !!selected && !side && !doc?.itemById.has(selected);
  const doneCount = layout.doneLanes;
  /** The company view has only the chart. */
  const onChart = page === 'chart' || !!company;
  /** Answers the "log this?" question. */
  const answerLog = async (log: boolean, note?: DateLogNotes) => {
    const ask = toLog;
    setToLog(null);
    if (!ask || !log) return;
    const cur = currentText(ask.path);
    if (cur === undefined) return;
    // Logged by you, when you're in the team, like anything else in the log.
    const by = meIn(readTeam(parse(cur)), settings?.yourName)?.id;
    const next = logDateChanges(cur, ask.moves, undefined, { ...note, ...(by ? { by } : {}) });
    const n = ask.moves.length;
    if (next !== cur) await saveTo(ask.path, next, cur, { author: 'you', source: 'chart', message: `Logged ${n} date change${n === 1 ? '' : 's'}` });
  };
  const logAsk = (() => {
    if (!toLog) return null;
    const t = currentText(toLog.path);
    if (t === undefined) return null;
    const d = parse(t);
    return toLog.moves.filter((m) => d.itemById.has(m.id)).map((m) => describeDateChange(d, m));
  })();

  return (
    <div className="app">
      <header className="topbar">
        <div className="title">
          <button className="icon-btn" aria-label="All plans" data-tip="All plans" onClick={goHome}><Icon name="home" size={17} /></button>
          {back && (
            <button className="back-btn" onClick={goBack} title={`Back to ${back.title}`}><Icon name="left" size={12} /> {back.title}</button>
          )}
          {logo && <img src={logo} alt="" className="logo" />}
          <PlanTitle title={doc.title ?? file.name} editable={!company && editing} onRename={(name) => {
            const line = `plan "${name.replace(/"/g, "'")}"`;
            // Older files start with "gantt"; either way the first title line is replaced.
            const next = /^\s*(plan|gantt)\b.*$/m.test(text) ? text.replace(/^\s*(plan|gantt)\b.*$/m, line) : `${line}\n${text}`;
            void commit(next, { author: 'you', source: 'chart', message: `Renamed the plan to ${name}` });
          }} />
          {company && <span className="file-name hide-s">{teams.length} team plan{teams.length === 1 ? '' : 's'}</span>}
          {!company && editing && (
            <nav className="segmented pages-nav" aria-label="Pages">
              {PAGES.map((p) => (
                <button key={p.key} aria-pressed={page === p.key} onClick={() => { setPage(p.key); closeUpdate(); }} title={p.name}>
                  {p.name}
                </button>
              ))}
            </nav>
          )}
        </div>
        <div className="actions">
          {company && (
            <div className="segmented hide-s" role="group" aria-label="Show">
              <button aria-pressed={!view.attention} onClick={() => setView({ ...view, attention: false })}>Everything</button>
              <button aria-pressed={!!view.attention} onClick={() => setView({ ...view, attention: true })}>Needs attention</button>
            </div>
          )}
          {editing && !company && (
            <button className="editing-pill" onClick={() => setReadOnly(true)} data-tip="You can move and add work. Click when done to lock it again">
              <Icon name="pencil" size={13} /> Editing · Done
            </button>
          )}
          {attention.length + problems > 0 ? (
            <button className={`issues-pill ${errors ? 'risk' : 'watch'}`} aria-pressed={side === (company ? 'company' : 'health')}
              onClick={() => { setSide(side === (company ? 'company' : 'health') ? null : company ? 'company' : 'health'); setHealthFocus(null); }}
              title={[...(company?.problems.map((p) => p.message) ?? []), ...attention.map((i) => i.title)].slice(0, 3).join('\n')}>
              <span className="dot" /><span>{attention.length + problems}<span className="hide-s"> to look at</span></span>
            </button>
          ) : (
            <button className="issues-pill ok" onClick={() => !company && setSide(side === 'health' ? null : 'health')}><span className="dot" /><span className="hide-s">On track</span></button>
          )}
          {settings && <AgentButton connected={connected} onClick={() => {
            const ask = document.getElementById('ask-input');
            if (connected && ask) ask.focus(); else setModal('claude');
          }} />}
          <div className="menu-anchor">
            <button className={`icon-btn bordered${menu ? ' on' : ''}`} data-view-menu aria-label="More" aria-haspopup="menu" aria-expanded={!!menu}
              data-tip={menu ? undefined : company ? 'Present, share, what to show and teams' : 'Present, share, read only, what to show, history and customise'}
              onClick={() => setMenu(menu ? null : 'more')}><Icon name="more" size={17} strokeWidth={2.6} /></button>
            {menu === 'more' && (
              <MoreMenu onClose={() => setMenu(null)} items={[
                { icon: 'play', label: 'Present', run: () => setModal('present') },
                { icon: 'share', label: 'Share', run: () => setModal('share') },
                ...(company ? [] : [{ icon: 'lock', label: 'Read only', on: !editing, run: () => setReadOnly(editing), keepOpen: true }]),
                'sep',
                ...(onChart ? [{ icon: 'layers', label: 'What to show', run: () => setMenu('show'), keepOpen: true }] : []),
                ...(company
                  ? [{ icon: 'company', label: 'Teams', run: () => setSide(side === 'company' ? null : 'company') }]
                  : [
                    { icon: 'history', label: 'History', run: () => setSide(side === 'history' ? null : 'history') },
                    { icon: 'sliders', label: 'Customise', run: () => openCustomise() },
                  ]),
              ]} />
            )}
            {menu === 'show' && (
              <ViewMenu doc={doc} view={view} onView={setView} allDeps={allDeps} onAllDeps={setAllDeps} doneCount={doneCount} onClose={() => setMenu(null)}
                {...(company ? {} : { compare, onCompare: setCompare })} />
            )}
          </div>
        </div>
      </header>

      {draft && draft.path === file.path && (
        <div className="draftbar">
          <Icon name="sparkle" size={14} />
          <span className="grow"><b>Claude drafted this from your note.</b> Check the dates, drag anything that’s off, or tell Claude below.</span>
          <button className="small" onClick={() => { void saveTo(file.path, draft.template, text, { author: 'you', source: 'draft', message: 'Undid Claude’s draft' }); setDraft(null); }}>Undo the draft</button>
          <button className="small primary" onClick={() => setDraft(null)}>Keep it</button>
        </div>
      )}

      <div className="body">
        <main className="main">
          {!onChart && (page === 'log' || page === 'reports') ? (
            <LogPage doc={doc} path={file.path} platform={platform} settings={settings} issues={issues} font={theme.font} logo={logo}
              tab={page === 'reports' ? 'updates' : 'log'} onOpenUpdate={openUpdate} draftsSeen={updatesSeen}
              commit={(t, m) => void commit(t, { author: 'you', source: 'log', message: m })} />
          ) : !onChart && page === 'team' ? (
            <TeamPage doc={doc} path={file.path} platform={platform}
              commit={(t, m) => void commit(t, { author: 'you', source: 'team', message: m })} onPresent={() => setModal('present')} />
          ) : (<div className="chart-page">
            <ViewSwitch view={view} onView={setView} />
            {board ? (
            <Board board={board} {...(company ? {
              // The company view is read from the teams' plans: a card opens its team's plan there.
              onOpen: (id: string) => {
                const ini = doc.initiatives.find((i) => i.id === id);
                const team = ini && company.teamOfVision.get(ini.visionId);
                const own = team && company.teams.find((t) => t.ref.id === team)?.doc?.initiatives.find((i) => i.title === ini.title);
                if (team) openTeam(team, own ? own.id : undefined);
              },
            } : {
              onOpen: (id: string) => select(`#${id}`),
              onAddWords: (id: string) => {
                select(`#${id}`);
                setTimeout(() => document.getElementById('f-ini-public')?.focus(), 60);
              },
              onKeepInternal: (id: string) => {
                const ini = doc.initiatives.find((i) => i.id === id);
                if (ini) change(setAudience(doc, id, { internal: true }), `${ini.title} is now kept from customers`);
              },
            })} />
            ) : (<Chart
            doc={doc} layout={layout} theme={theme} issues={issues} allDeps={allDeps}
            selected={selected} onSelect={select} readOnly={!company && !editing}
            onToggle={(id) => setView((v) => toggleGroup(v, id))}
            onToggleAll={(collapse) => setView((v) => setAllGroups(v, collapse))}
            onFreeze={company ? undefined : (line) => openCustomise('timeline', line)}
            onOpenGroup={company ? (id) => { const t = id.startsWith('plan:') ? id.slice(5) : company.teamOfVision.get(id); if (t) openTeam(t); } : undefined}
            canOpenGroup={company ? (id) => id.startsWith('plan:') || company.teamOfVision.has(id) : undefined}
            openGroupLabel="Open the plan"
            renderPopoverActions={company ? companyActions : (id: string) => {
              const it = doc.itemById.get(id);
              return it && editing ? <PhaseActions key={it.id} doc={doc} it={it} waiting={waitersOf(it.id)} commit={(t, m) => change(t, m, () => it.id)}
                onDelete={() => { removeSelected(it.id); setSelected(null); }} onOpenInitiative={() => select(`#${it.initiativeId}`)} /> : null;
            }}
            {...(company ? {} : {
              cards: false,
              phaseCard: true,
              renderPhaseUpdates: (id: string) => {
                const it = doc.itemById.get(id);
                return it ? <PhaseUpdates doc={doc} it={it} me={meIn(readTeam(doc), settings?.yourName)?.id}
                  commit={editing ? (t, m) => change(t, m, () => it.id) : undefined} onOpenLog={() => setPage('log')} /> : null;
              },
              ...(editing ? { onPhaseCommit: (t: string, m: string, id: string) => change(t, m, (d) => (d.itemById.has(id) ? id : d.items.find((x) => x.line === doc.itemById.get(id)?.line)?.id ?? null)), onPreview: setDatePreview } : {}),
              onIssueOptions: (i: { id: string }) => { setHealthFocus(i.id); setSide('health'); },
              onSelectInitiative: (id: string) => select(`#${id}`),
              onSelectVision: (id: string) => select(`@${id}`),
              ...(editing ? {
                onAddRow, onMove, onRelane, laneHint, onLaneHint: setLaneHint, laneDrag, onLaneDrag: setLaneDrag, onMoveSeam, onAddAt, onMoveVision, onMoveInitiative, onMovePhase, onLink, onUnlink, onRename, onRenamePhase,
                onQuestions: (t: string, m: string, id: string) => change(t, m, () => id),
              } : {}),
              ghost,
              multi, onMulti: setMulti, onExportSelection: () => setModal('share-selection'), baseline: compare ? baseline : null,
            })}
          />)}
          </div>)}
          {!onChart && page === 'reports' && updateWeek !== false && (
            // A week's update, brought forward over the weekly updates: Esc, the close button or a click outside puts it back.
            <div className="focus-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) closeUpdate(); }}>
              <div className="focus-modal update-modal" role="dialog" aria-modal="true" aria-label="Weekly report"
                onKeyDown={(e) => { if (e.key === 'Escape' && !modal) { e.stopPropagation(); closeUpdate(); } }}>
                <ReportPage key={`${file.path}:${updateWeek ?? ''}`} startWeek={updateWeek} onClose={closeUpdate} doc={doc} path={file.path} platform={platform} issues={issues} font={theme.font} logo={logo}
                  commit={(t, m) => void commit(t, { author: 'you', source: 'update', message: m })} />
              </div>
            </div>
          )}
          {!company && (page === 'chart' || page === 'log' || page === 'reports') && (connected || proposal) && (
            <AskBar doc={doc} platform={platform} path={file.path} text={text} selected={onChart ? selected : null} proposal={proposal} connected={connected}
              me={meIn(readTeam(doc), settings?.yourName)?.id}
              onProposal={propose} onApply={applyProposal} onDiscard={() => setProposal(null)} />
          )}
        </main>
        {showInspector && (
          <Inspector doc={doc} issues={issues} selected={selected!} commit={change} select={select}
            onOptions={(i) => { setHealthFocus(i.id); setSide('health'); }} onClose={() => setSelected(null)}
            onExportGoal={(id) => { setShareGoals([id]); setModal('share'); }} />
        )}
        {side === 'health' && !company && (
          <IssuesPanel doc={doc} issues={issues} platform={platform} path={file.path} text={text} connected={connected} focus={healthFocus}
            onSelect={(id) => { setSelected(id); openGoalOf(doc, id); }} onApply={commit} onPropose={setProposal} onCustomise={() => openCustomise('rules')} onClose={() => setSide(null)} />
        )}
        {side === 'company' && company && (
          <CompanyPanel company={company} issues={issues} teams={teams.map((t) => ({ ref: t.ref, name: teamName(t.ref.id), loaded: !!t.file, error: t.error }))}
            onSelect={(id) => { setSelected(id); openGoalOf(doc, id); }} onOpenTeam={openTeam} onAddTeams={addTeams} onRemoveTeam={removeTeam} onClose={() => setSide(null)}
            dateLog={<DateLog doc={doc} theme={theme} platform={platform} commit={removeCompanyDateChange} onSelect={(id) => {
              setSelected(id);
              const v = doc.itemById.get(id)?.visionId;
              if (v) setView((x) => (x.collapsed[v] === false ? x : { ...x, collapsed: { ...x.collapsed, [v]: false } }));
            }} />} />
        )}
        {side === 'history' && !company && (
          <HistoryPanel platform={platform} path={file.path} current={text} onRevert={commit} onClose={() => setSide(null)} compare={compare} onCompare={setCompare}
            dateLog={<DateLog doc={doc} theme={theme} platform={platform} commit={(t, m) => void commit(t, { author: 'you', source: 'chart', message: m })}
              onSelect={(id) => {
                // Keep the log open, show the phase (opening its goal if it's folded away).
                setSelected(id);
                const v = doc.itemById.get(id)?.visionId;
                if (v) setView((x) => (x.collapsed[v] === false ? x : { ...x, collapsed: { ...x.collapsed, [v]: false } }));
              }} />} />
        )}
      </div>

      {modal === 'share-selection' && multi.length > 0 && (
        // Only what was picked with Cmd/Ctrl+click: its goals and initiatives open, on its own months.
        <ExportDialog doc={doc} file={file} view={{ ...view, sections, onlyItems: multi, collapsed: {}, collapseByDefault: false, hideUndecided: true }} allDeps={allDeps}
          theme={theme} logo={logo} platform={platform} onClose={() => setModal(null)} selection={multi.length} />
      )}
      {modal === 'share' && (
        <ExportDialog doc={doc} file={file} view={{ ...view, sections }} allDeps={allDeps} theme={theme} logo={logo} platform={platform} onClose={() => { setModal(null); setShareGoals(undefined); }} startGoals={shareGoals}
          shared={snapshotView(view, { allDeps, compare, page: onChart ? 'chart' : page })} />
      )}
      {modal === 'customise' && settings && (
        <CustomiseDialog platform={platform} settings={settings} onSettings={setSettings} doc={doc} text={text} path={file.path} fileName={file.name} tab={customiseTab} focusFreeze={freezeFocus}
          onPlanChange={(t, msg) => void commit(t, { author: 'you', source: 'customise', message: msg })} onClose={() => setModal(null)} />
      )}
      {modal === 'new' && (
        <NewPlanDialog platform={platform} brand={settings?.brand} description={newDescription} connected={connected} onClose={() => setModal(null)}
          onCreated={(f, d) => { open(f); if (d) setDraft({ path: f.path, template: d.template }); }} />
      )}
      {modal === 'claude' && settings && <ClaudeSetupDialog platform={platform} settings={settings} onSettings={setSettings} onClose={() => setModal(null)} />}
      {modal === 'present' && (
        <Presentation doc={doc} issues={issues} theme={theme} logo={logo} platform={platform} path={file.path} company={!!company} view={view} onExit={() => setModal(null)} />
      )}

      {doneAsk && !company && !(logAsk && logAsk.length) && doneAsk.path === file.path && (() => {
        // Only what is still done (a phase reopened, or undone, drops out).
        const items = doneAsk.ids.map((id) => doc.itemById.get(id)).filter((it): it is NonNullable<typeof it> => !!it?.done);
        if (!items.length) return null;
        const titles = items.map((it) => itemTitle(doc, it));
        const inis = [...new Set(items.map((it) => it.initiativeId))];
        return <DoneAsk titles={titles} onAnswer={(log) => {
          setDoneAsk(null);
          if (log) setQuickLog({ kind: 'delivered', text: `${titles.join(', ')} ${titles.length === 1 ? 'is' : 'are'} done. `, ...(inis.length === 1 ? { about: `ini:${inis[0]}` } : {}) });
        }} />;
      })()}
      {archiveAsk && !company && !doneAsk && !quickLog && !(logAsk && logAsk.length) && archiveAsk.path === file.path && (() => {
        // Only goals still finished and not archived yet (a phase reopened, or undone, drops it out).
        const goals = archiveAsk.ids.map((id) => doc.visions.find((v) => v.id === id)).filter((v): v is NonNullable<typeof v> => !!v && !v.archived && goalFinished(v));
        if (!goals.length) return null;
        return <ArchiveAsk titles={goals.map((v) => v.title)} onAnswer={(archive) => {
          setArchiveAsk(null);
          if (!archive) return;
          let t = text;
          for (const v of goals) t = setVisionArchived(parse(t), v.id, true);
          void commit(t, { author: 'you', source: 'chart', message: `Archived ${goals.map((v) => v.title).join(' and ')}` });
        }} />;
      })()}
      {quickLog && !company && (
        <QuickLog doc={doc} path={file.path} settings={settings} initial={quickLog} onClose={() => setQuickLog(null)}
          commit={(t, m) => void commit(t, { author: 'you', source: 'log', message: m })} />
      )}
      {logAsk && logAsk.length > 0 && <LogAsk key={toLog?.path} moves={logAsk} onAnswer={(log, note) => void answerLog(log, note)} />}
      {toast && (
        <div className="toast" role="status" onMouseEnter={() => setToastHeld(true)} onMouseLeave={() => setToastHeld(false)}>
          <span>{toast.message}</span>
          {toast.undo && <button onClick={() => { setToastHeld(false); void undo(); }} title={`Undo (${/Mac/.test(navigator.platform) ? '⌘Z' : 'Ctrl+Z'})`}>Undo <kbd className="kbd on-dark">{/Mac/.test(navigator.platform) ? '⌘Z' : 'Ctrl+Z'}</kbd></button>}
          {toast.undo && !company && toast.undo.path === file.path && <button onClick={() => { setToast(null); setToastHeld(false); setSide('history'); }}>History</button>}
          <button className="toast-close" aria-label="Dismiss" onClick={() => { setToast(null); setToastHeld(false); }}><Icon name="close" size={12} strokeWidth={2} /></button>
        </div>
      )}
    </div>
  );
}
