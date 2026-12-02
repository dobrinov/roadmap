import { uiPhaseColors } from './theme';
import { type ReactNode, useEffect, useState } from 'react';
import { type Doc, computeIssues, countable, docRange, docToday, isEvent, isSpacePath, parse, parseSpace } from '@gantt/core';
import type { PlanFile, Platform } from './platform';
import { healthOf } from './health';
import { AppMark, Icon } from './icons';

const EXAMPLES = [
  'Payments H1: Apple Pay in March after Apple’s review, card controls, then virtual cards in May',
  'Mobile app relaunch: design sprint in January, beta in April, launch before summer',
  'Data platform: move to the new warehouse, retire the old one by June',
];

interface Card { path: string; name: string; title: string; space: boolean; doc?: Doc; teams?: number; problems: number; errors: number }

/** A tiny picture of the plan: one thin bar per phase still to come. */
function Thumb({ doc }: { doc: Doc }) {
  const r = docRange(doc);
  const span = Math.max(1, r.end - r.start);
  const today = docToday(doc);
  const inis = doc.initiatives.filter((i) => !i.maybe && i.items.some((x) => !x.done)).slice(0, 7);
  return (
    <div className="thumb" aria-hidden="true">
      {inis.map((ini, k) => ini.items.filter((x) => !isEvent(doc, x)).map((x) => (
        <i key={x.id} style={{ left: `${((x.start - r.start) / span) * 100}%`, width: `${Math.max(1, ((x.end - x.start) / span) * 100)}%`, top: 8 + k * 9, background: x.done ? 'var(--line)' : ini.blocked ? 'var(--risk)' : uiPhaseColors(doc.phaseById.get(x.phase)?.color ?? 'slate').border }} />
      )))}
      {today >= r.start && today <= r.end && <span className="thumb-today" style={{ left: `${((today - r.start) / span) * 100}%` }} />}
    </div>
  );
}

export function Welcome({ platform, connected, onOpen, onNew, onNewSpace, claudeChip }: {
  platform: Platform; connected: boolean; onOpen: (f: PlanFile) => void; onNew: (description: string) => void; onNewSpace: () => void;
  /** Shown while Claude isn't connected: the way to set it up. */
  claudeChip?: ReactNode;
}) {
  const [cards, setCards] = useState<Card[]>([]);
  const [desc, setDesc] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    platform.recent().then(async (list) => {
      const out = await Promise.all(list.slice(0, 9).map(async (r): Promise<Card | null> => {
        try {
          const f = { text: await platform.peekFile(r.path) };
          if (isSpacePath(r.path)) {
            const sp = parseSpace(f.text);
            return { path: r.path, name: r.name, title: sp.title ?? r.name, space: true, teams: sp.teams.length, problems: 0, errors: 0 };
          }
          const doc = parse(f.text);
          const iss = countable(computeIssues(doc));
          return { path: r.path, name: r.name, title: doc.title ?? r.name, space: false, doc, problems: healthOf(iss).total, errors: healthOf(iss).errors };
        } catch { return null; }
      }));
      // Company roadmaps go last: opening one and then a team plan from it would otherwise reshuffle the list.
      const found = out.filter((c): c is Card => !!c);
      if (live) setCards([...found.filter((c) => !c.space), ...found.filter((c) => c.space)]);
    }).catch(() => {});
    return () => { live = false; };
  }, [platform]);

  const open = async (path: string) => {
    try { onOpen(await platform.readFile(path)); } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="welcome">
      <header className="topbar welcome-top">
        <AppMark size={28} /><span className="welcome-name">Roadmap</span><span className="grow" />
        {claudeChip}
        <button className="small ghost" aria-label="Open a file" onClick={async () => { try { const f = await platform.openFile(); if (f) onOpen(f); } catch (e) { setError((e as Error).message); } }}><Icon name="open" size={14} /><span className="hide-s"> Open a file…</span></button>
        <button className="small ghost" aria-label="Company view" onClick={onNewSpace}><Icon name="company" size={14} /><span className="hide-s"> Company view…</span></button>
      </header>
      <div className="welcome-inner">
        <div className="hero">
          <h1>What are you planning?</h1>
          {connected ? <>
          <p className="muted">Describe it the way you would to a colleague. Claude drafts the plan with sensible defaults, and you adjust from there.</p>
          <form className="composer" onSubmit={(e) => { e.preventDefault(); onNew(desc.trim()); }}>
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} aria-label="Describe your plan"
              placeholder="e.g. Payments H1: Apple Pay in March after Apple’s review, then virtual cards in May"
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onNew(desc.trim()); } }} />
            <div className="row gap">
              <span className="faint small grow">Nothing is final until you keep it.</span>
              <button type="button" className="small" onClick={() => onNew('')}>Start blank</button>
              <button type="submit" className="primary small" disabled={!desc.trim()}><Icon name="sparkle" size={13} /> Draft the plan</button>
            </div>
          </form>
          <div className="examples">
            {EXAMPLES.map((x) => <button key={x} className="example" onClick={() => setDesc(x)}>{x}</button>)}
          </div>
          </> : <>
          <p className="muted">Start from sensible defaults: name it, pick how far ahead, and adjust from there.</p>
          <div className="row gap"><button className="primary" onClick={() => onNew('')}><Icon name="plus" size={14} /> New plan</button></div>
          </>}
        </div>
        {cards.length > 0 && (
          <>
            <div className="section-h">Recent</div>
            <div className="cards">
              {cards.map((c) => (
                <button key={c.path} className="card" onClick={() => open(c.path)} title={c.path}>
                  {c.space ? <div className="thumb space" aria-hidden="true"><Icon name="company" size={26} strokeWidth={1.2} /></div> : c.doc && <Thumb doc={c.doc} />}
                  <span className="card-t">{c.title}</span>
                  <span className="card-m">{c.space ? `Company view · ${c.teams} team plan${c.teams === 1 ? '' : 's'}` : c.name}</span>
                  {!c.space && (
                    <span className="card-m">{c.problems ? <><span className={`dot ${c.errors ? 'error' : 'warning'}`} />{c.problems} to look at</> : <><span className="dot ok" />On track</>}</span>
                  )}
                </button>
              ))}
            </div>
          </>
        )}
        {error && <p className="error-text">{error}</p>}
      </div>
    </div>
  );
}
