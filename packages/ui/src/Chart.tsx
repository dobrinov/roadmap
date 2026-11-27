import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Doc, Issue } from '@gantt/core';
import { dependentsOf, formatShort, initiativeStatus, itemTitle, phaseColors } from '@gantt/core';
import { fillLayout, type Layout, type Row } from './layout';
import { DepLines, Grid, MarkDefs, RowMarks } from './Marks';
import { type Theme, toneColor } from './theme';
import { Icon } from './icons';

export interface ChartProps {
  doc: Doc;
  layout: Layout;
  theme: Theme;
  issues: Issue[];
  allDeps: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onToggle: (visionId: string) => void;
  /** Rendered inside the popover for the selected item, or "#<initiative id>" (comment box, actions). */
  renderPopoverActions?: (id: string) => ReactNode;
  /** Shows an "open" button on vision rows (company view: open the team's plan). */
  onOpenGroup?: (visionId: string) => void;
  openGroupLabel?: string;
  readOnly?: boolean;
}

const HEADER_H = 36;

export function Chart(props: ChartProps) {
  const { doc, theme, selected } = props;
  const [hover, setHover] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);

  // Fill the visible area: more months to the right, grid lines to the bottom.
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight - HEADER_H - 8 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const layout = useMemo(() => fillLayout(props.layout, room.w, room.h), [props.layout, room.w, room.h]);

  // Scroll so that "today" is in view when the zoom changes.
  useEffect(() => {
    const el = scroller.current;
    if (!el || layout.todayX === null) return;
    el.scrollLeft = Math.max(0, layout.todayX - el.clientWidth * 0.35);
  }, [layout.ppd]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!selected) setAnchor(null); }, [selected]);

  const handlers = {
    selected,
    onPick: (id: string, a: { x: number; y: number }) => {
      if (selected === id) { props.onSelect(null); return; }
      setAnchor(a);
      props.onSelect(id);
    },
    onEnter: (id: string) => setHover(id),
    onLeave: () => setHover(null),
  };

  const item = selected ? doc.itemById.get(selected) : undefined;
  const popover = useMemo(() => {
    if (!item || !anchor) return null;
    const ph = doc.phaseById.get(item.phase)!;
    const c = phaseColors(ph.color);
    const facts: Array<{ k: string; v: string; tone?: 'risk' }> = [];
    const issue = props.issues.find((i) => i.itemId === item.id && (i.severity === 'error' || i.severity === 'warning'));
    if (issue) facts.push({ k: 'Problem', v: issue.title, tone: 'risk' });
    if (item.by) facts.push({ k: 'Waiting on', v: item.by });
    if (item.after.length) facts.push({ k: 'After', v: item.after.map((a) => (doc.itemById.get(a) ? itemTitle(doc, doc.itemById.get(a)!) : a)).join(', ') });
    const deps = dependentsOf(doc, item.id);
    if (deps.length) facts.push({ k: 'Unblocks', v: deps.map((d) => itemTitle(doc, d)).join(', ') });
    const ms = ph.style === 'milestone';
    const when = ms ? formatShort(item.start) : `${formatShort(item.start)} – ${item.softEnd ? '~' : ''}${formatShort(item.end)}`;
    const weeks = Math.round((item.end - item.start + 1) / 7);
    return { item, ph, c, facts, when: ms ? `${when}${item.tentative ? ' (tentative)' : ''}` : `${when} · ${weeks || 1} week${weeks === 1 ? '' : 's'}` };
  }, [item, anchor, doc, props.issues]);

  const ini = selected?.startsWith('#') ? doc.initiatives.find((i) => i.id === selected.slice(1)) : undefined;
  const iniPop = useMemo(() => {
    if (!ini || !anchor) return null;
    const st = initiativeStatus(doc, ini, props.issues);
    const vision = doc.visions.find((v) => v.id === ini.visionId);
    const where = (id: string) => {
      const other = doc.itemById.get(id);
      const oi = other && doc.initiatives.find((i) => i.id === other.initiativeId);
      const ov = oi && doc.visions.find((v) => v.id === oi.visionId);
      return oi ? `${ov && ov.id !== ini.visionId ? `${ov.title}: ` : ''}${oi.title}` : id;
    };
    const facts: Array<{ k: string; v: string; tone?: 'risk' }> = [];
    if (st.tone === 'risk' || st.tone === 'watch') facts.push({ k: 'Problem', v: st.text, tone: st.tone === 'risk' ? 'risk' : undefined });
    const launches = ini.items.filter((it) => doc.phaseById.get(it.phase)?.style === 'milestone');
    if (launches.length) facts.push({ k: 'Launches', v: launches.map((l) => `${itemTitle(doc, l)} ${formatShort(l.start)}${l.tentative ? '?' : ''}`).join(', ') });
    const waits = [...new Set(ini.items.flatMap((it) => it.after).filter((a) => doc.itemById.get(a)?.initiativeId !== ini.id).map(where))];
    if (waits.length) facts.push({ k: 'Waits on', v: waits.join(', ') });
    const ids = new Set(ini.items.map((i) => i.id));
    const blocks = [...new Set(doc.items.filter((it) => it.initiativeId !== ini.id && it.after.some((a) => ids.has(a))).map((it) => where(it.id)))];
    if (blocks.length) facts.push({ k: 'Unblocks', v: blocks.join(', ') });
    const all = ini.items;
    const when = all.length ? `${formatShort(Math.min(...all.map((i) => i.start)))} – ${formatShort(Math.max(...all.map((i) => i.end)))}` : ini.maybe ? `Maybe ${ini.maybe.text}`.trim() : 'No dates yet';
    return { st, facts, when: vision ? `${vision.title} · ${when}` : when };
  }, [ini, anchor, doc, props.issues]);

  const popW = 320;
  const popX = anchor ? Math.max(8, Math.min(anchor.x, layout.width - popW - 8)) : 0;
  const popBelow = anchor ? anchor.y + 10 + 260 < props.layout.height + 120 : true;
  const popY = anchor ? (popBelow ? anchor.y + 10 : Math.max(0, anchor.y - 300)) : 0;

  return (
    <div className="chart" ref={scroller}>
      <div className="chart-labels">
        <div className="chart-labels-head" style={{ height: HEADER_H, position: 'sticky', top: 0, background: 'var(--bg)', zIndex: 3 }} />
        {layout.rows.map((r) => <Label key={r.key} row={r} theme={theme} onToggle={props.onToggle} onOpen={props.onOpenGroup} openLabel={props.openGroupLabel} />)}
      </div>
      <div className="chart-scroll" ref={area} onClick={(e) => { if (e.target === e.currentTarget) props.onSelect(null); }}>
        <div style={{ position: 'relative', width: layout.width, minHeight: '100%' }}>
          <div className="chart-months" style={{ height: HEADER_H }}>
            {layout.months.map((m) => (
              <div key={m.x} className={m.current ? 'month current' : 'month'} style={{ left: m.x, width: m.w }}>{m.label}</div>
            ))}
            {layout.todayX !== null && <div className="today-label" style={{ left: layout.todayX - 18 }}>Today</div>}
          </div>
          <svg width={layout.width} height={layout.height + 8} className="chart-svg" fontFamily={theme.font}
            onClick={(e) => { if ((e.target as Element).tagName === 'svg') props.onSelect(null); }}>
            <MarkDefs layout={layout} />
            <Grid layout={layout} theme={theme} />
            <DepLines layout={layout} theme={theme} focus={hover ?? selected} all={props.allDeps} />
            {layout.rows.map((r) => <RowMarks key={r.key} row={r} theme={theme} handlers={props.readOnly && !selected ? { ...handlers } : handlers} />)}
            {layout.todayX !== null && <line x1={layout.todayX} x2={layout.todayX} y1={0} y2={layout.height + 8} stroke={theme.text} strokeWidth="1" />}
          </svg>
          {ini && iniPop && anchor && (
            <div className="popover" role="dialog" aria-label={ini.title} style={{ left: popX, top: HEADER_H + popY, width: popW }}>
              <div className="popover-head">
                <span className="chip" style={{ background: toneColor(theme, iniPop.st.tone) + '22', color: toneColor(theme, iniPop.st.tone) }}>
                  {{ risk: 'At risk', watch: 'Watch', ok: 'On track', done: 'Done', maybe: 'Not committed' }[iniPop.st.tone]}
                </span>
                <button className="icon-btn small" aria-label="Close" onClick={() => props.onSelect(null)}><Icon name="close" size={12} /></button>
              </div>
              <div className="popover-title">{ini.title}</div>
              <div className="popover-when">{iniPop.when}</div>
              {iniPop.facts.length > 0 && (
                <dl className="facts">
                  {iniPop.facts.map((f) => (
                    <div key={f.k}><dt>{f.k}</dt><dd style={f.tone ? { color: toneColor(theme, 'risk') } : undefined}>{f.v}</dd></div>
                  ))}
                </dl>
              )}
              {props.renderPopoverActions?.(`#${ini.id}`)}
            </div>
          )}
          {popover && anchor && (
            <div className="popover" role="dialog" aria-label={itemTitle(doc, popover.item)} style={{ left: popX, top: HEADER_H + popY, width: popW }}>
              <div className="popover-head">
                <span className="chip" style={{ background: popover.c.soft, color: popover.c.text === '#FFFFFF' ? popover.c.border : popover.c.text }}>{popover.ph.name}</span>
                {popover.item.fixed && <span className="chip subtle" title="Agreed date. Claude won't move it unless you ask."><Icon name="lock" size={11} /> Fixed date</span>}
                {popover.item.done && <span className="chip subtle">Done</span>}
                <button className="icon-btn small" aria-label="Close" onClick={() => props.onSelect(null)}><Icon name="close" size={12} /></button>
              </div>
              <div className="popover-title">{itemTitle(doc, popover.item)}</div>
              <div className="popover-when">{popover.when}</div>
              {popover.facts.length > 0 && (
                <dl className="facts">
                  {popover.facts.map((f) => (
                    <div key={f.k}><dt>{f.k}</dt><dd style={f.tone ? { color: toneColor(theme, 'risk') } : undefined}>{f.v}</dd></div>
                  ))}
                </dl>
              )}
              {props.renderPopoverActions?.(popover.item.id)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Label({ row, theme, onToggle, onOpen, openLabel = 'Open' }: { row: Row; theme: Theme; onToggle: (id: string) => void; onOpen?: (id: string) => void; openLabel?: string }) {
  const flag = row.status && (row.status.tone === 'risk' || row.status.tone === 'watch');
  return (
    <div className={`label label-${row.kind}${row.undecided ? ' undecided' : ''}`} style={{ height: row.h, paddingLeft: 8 + row.depth * 18 }} title={row.status?.text}>
      {row.canToggle ? (
        <button className="toggle" aria-expanded={row.expanded} aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${row.title}`} onClick={() => onToggle(row.visionId)}>
          <Icon name="chevron" size={12} style={{ transform: row.expanded ? 'rotate(90deg)' : undefined }} />
        </button>
      ) : row.kind === 'vision' ? <span className="toggle-space" /> : null}
      {row.kind === 'task' && row.phaseColor && <span className="swatch" style={{ background: row.phaseColor.fill, borderColor: row.phaseColor.border }} />}
      <span className="label-text">{row.title}</span>
      {flag && <span className="dot" aria-label={row.status!.text} style={{ background: toneColor(theme, row.status!.tone) }} />}
      {onOpen && row.kind === 'vision' && (
        <button className="label-open" title={`${openLabel}: ${row.title}`} aria-label={`${openLabel}: ${row.title}`} onClick={() => onOpen(row.visionId)}>
          <Icon name="right" size={12} />
        </button>
      )}
    </div>
  );
}
