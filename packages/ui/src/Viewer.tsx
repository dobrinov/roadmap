import { useEffect, useMemo, useRef, useState } from 'react';
import { computeIssues, docToday, parse } from '@gantt/core';
import { Board } from './Board';
import { buildBoard } from './overview';
import { Chart } from './Chart';
import { computeLayout, defaultView, isZoom, setAllGroups, toggleGroup, type ViewState } from './layout';
import { ViewSwitch } from './ViewSwitch';
import { DoneToggle, KeyBar } from './KeyBar';
import { Presentation } from './Presentation';
import type { Platform } from './platform';
import { applyTheme, themeFor } from './theme';
import { Icon } from './icons';
import { installTips } from './tips';
import { healthIssues, healthLabel, healthOf } from './health';

const noopPlatform = {
  history: async () => [],
  setFullscreen: (on: boolean) => {
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  },
} as unknown as Platform;

/**
 * Read-only chart for exported HTML files and the embed script. An HTML export passes the view it was made from
 * (zoom, open rows, filters, dependency lines), so it opens the way it looked in the app.
 */
export function Viewer({ text, logo, mode = 'light', company = false, view: initialView, allDeps: initialDeps = false }: {
  text: string; logo?: string | null; mode?: 'light' | 'dark'; company?: boolean; view?: Partial<ViewState>; allDeps?: boolean;
}) {
  const doc = useMemo(() => parse(text), [text]);
  const issues = useMemo(() => computeIssues(doc), [doc]);
  // Never editable: an export has no "Add initiative" rows, whatever view it came from.
  // A zoom this version doesn't have (Years, in files exported before it was dropped) opens at the plan's default.
  const [view, setView] = useState<ViewState>(() => {
    const d = defaultView(doc);
    return { ...d, ...initialView, zoom: isZoom(initialView?.zoom) ? initialView.zoom : d.zoom, company, editable: false };
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [allDeps, setAllDeps] = useState(initialDeps);
  const [present, setPresent] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const theme = useMemo(() => themeFor(doc.brand, mode), [doc.brand, mode]);
  const layout = useMemo(() => computeLayout(doc, view, issues), [doc, view, issues]);
  const board = useMemo(() => (view.board ? buildBoard(doc, issues, view.board, docToday(doc), view.reach) : null), [doc, view.board, view.reach, issues]);
  useEffect(() => { if (root.current) applyTheme(theme, root.current); }, [theme]);
  useEffect(() => { if (root.current) installTips(root.current.getRootNode() as Document | ShadowRoot, root.current); }, []);
  const counted = healthIssues(issues);
  const health = healthOf(counted);

  return (
    <div className="app viewer" ref={root}>
      <header className="topbar">
        <div className="title">
          {logo && <img src={logo} alt="" className="logo" />}
          <span className="plan-name">{doc.title ?? 'Plan'}</span>
          {doc.brand.name && <span className="faint small">{doc.brand.name}</span>}
        </div>
        <div className="actions">
          {health.total > 0 && <span className={`issues-pill static ${health.errors ? 'risk' : 'watch'}`} title={counted.map((i) => i.title).join('\n')}><span className="dot" />{healthLabel(health)}</span>}
          <DoneToggle view={view} hidden={layout.doneLanes} onView={setView} />
          <ViewSwitch view={view} onView={setView} inline />
          <button className={`icon-btn${showKey ? ' on' : ''}`} aria-label="Key" data-tip="Key and filters" onClick={() => setShowKey(!showKey)}><Icon name="key" /></button>
          <button className="icon-btn" aria-label="Present" data-tip="Present" onClick={() => setPresent(true)}><Icon name="present" /></button>
        </div>
      </header>
      {showKey && <KeyBar doc={doc} view={view} onView={setView} allDeps={allDeps} onAllDeps={setAllDeps} />}
      <div className="body">
        <main className="main">
          {board ? <Board board={board} /> : (
            <Chart doc={doc} layout={layout} theme={theme} issues={issues} allDeps={allDeps} selected={selected} onSelect={setSelected} readOnly
              onToggle={(id) => setView((v) => toggleGroup(v, id))} onToggleAll={(collapse) => setView((v) => setAllGroups(v, collapse))} />
          )}
        </main>
      </div>
      {present && <Presentation doc={doc} issues={issues} theme={theme} logo={logo ?? null} platform={noopPlatform} path="" company={company} onExit={() => setPresent(false)} />}
    </div>
  );
}
