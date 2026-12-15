import type { ReactNode } from 'react';
import type { Status } from '@gantt/core';
import type { Layout, Row, Seg } from './layout';
import { type Theme, themedColors } from './theme';

export interface MarkHandlers {
  selected?: string | null;
  /** `y` is the bottom of what was clicked and `top` its top, both in chart coordinates. */
  onPick?: (itemId: string, anchor: { x: number; y: number; top: number }, additive?: boolean) => void;
  /** Phases and launches picked with Cmd/Ctrl+click: outlined like the selection. */
  multi?: Set<string> | null;
  onEnter?: (itemId: string) => void;
  onLeave?: () => void;
  /** Hovering a bar: its whole name, its dates and where the bar is (chart coordinates). `null` on leaving. */
  onTip?: (tip: { text: string; when?: string; x: number; y: number; w: number } | null) => void;
  /** While hovering: the hovered item and everything linked to it. The rest fades back. */
  related?: Set<string> | null;
  /** Of those, the selection and what it's directly linked to: shown in full; the rest of the chain is quieter. */
  near?: Set<string> | null;
  /** Bars and launches can be dragged (the chart handles the pointer); bars get a handle on their right end. */
  draggable?: boolean;
}

/** A drag in progress: the item and how far it has moved (or, resizing, how much longer it is) in pixels. */
/** `resize` drags the end, `resize-start` the start. */
/** `seam`: the joined phase after it, whose start moves with its end. */
export interface DragState { id: string; mode: 'move' | 'resize' | 'resize-start'; dx: number; dy?: number; seam?: string }

function segIds(s: Seg, row: Row): string[] {
  switch (s.kind) {
    case 'bar': return s.itemIds;
    case 'ms': case 'tail': return [s.itemId];
    case 'pill': return s.pickId ? [s.pickId] : row.itemIds ?? [];
    default: return [];
  }
}

const safeId = (s: string) => s.replace(/[^a-zA-Z0-9]/g, '');

/** <defs> for hatched fills and soft (fading) ends, one per colour in use. */
export function MarkDefs({ layout, theme }: { layout: Layout; theme: Theme }) {
  const hatch = new Map<string, { fill: string; border: string }>();
  const soft = new Map<string, string>();
  for (const r of layout.rows) for (const s0 of r.segs) {
    const s = themedSeg(s0, theme);
    if (s.kind === 'bar' && (s.style === 'hatched' || s.upTo)) hatch.set(safeId(s.colors.border), s.upTo ? { fill: s.colors.soft, border: s.colors.border } : s.colors);
    if (s.kind === 'bar' && s.soft) soft.set(safeId(s.colors.fill), s.colors.fill);
  }
  return (
    <defs>
      {[...hatch].map(([id, c]) => (
        <pattern key={id} id={`hatch-${id}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="7" height="7" fill={c.fill} />
          <rect width="2" height="7" fill={c.border} opacity="0.28" />
        </pattern>
      ))}
      {[...soft].map(([id, fill]) => (
        <linearGradient key={id} id={`soft-${id}`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0.62" stopColor={fill} />
          <stop offset="1" stopColor={fill} stopOpacity="0.08" />
        </linearGradient>
      ))}
    </defs>
  );
}

/** A bar whose left and/or right ends are rounded (the joins inside a collapsed timeline stay square). */
function roundedBar(x: number, y: number, w: number, h: number, r: number, ends: { l: boolean; r: boolean }): string {
  const rl = ends.l ? Math.min(r, w / 2) : 0;
  const rr = ends.r ? Math.min(r, w / 2) : 0;
  return `M${x + rl} ${y}H${x + w - rr}${rr ? `Q${x + w} ${y} ${x + w} ${y + rr}V${y + h - rr}Q${x + w} ${y + h} ${x + w - rr} ${y + h}` : `V${y + h}`}H${x + rl}${rl ? `Q${x} ${y + h} ${x} ${y + h - rl}V${y + rl}Q${x} ${y} ${x + rl} ${y}` : `V${y}`}Z`;
}

/** A summary bar's colours for its health: red at risk, amber to watch, green on track, grey when done or undecided. */
export function pillColors(tone: Status['tone'], theme: Theme): { fill: string; stroke: string } {
  if (tone === 'risk') return { fill: theme.riskSoft, stroke: theme.risk };
  if (tone === 'watch') return { fill: theme.watchSoft, stroke: theme.watch };
  if (tone === 'ok') return { fill: theme.okSoft, stroke: theme.ok };
  return { fill: theme.line, stroke: 'transparent' };
}

/** A mark with its phase colours adjusted for a dark page. */
function themedSeg(s: Seg, theme: Theme): Seg {
  return theme.dark && 'colors' in s && s.colors ? { ...s, colors: themedColors(s.colors, theme) } as Seg : s;
}

/** A small "?" on a phase's corner: something about it isn't clear yet (open questions on its card). */
function QuestionDot({ x, y, theme, k }: { x: number; y: number; theme: Theme; k: number }) {
  const r = 6 * k;
  return (
    <g style={{ pointerEvents: 'none' }} className="question-dot">
      <circle cx={x} cy={y} r={r} fill={theme.accent} stroke={theme.surface} strokeWidth={1.5} />
      <text x={x} y={y + 3 * k} textAnchor="middle" fontSize={8.5 * k} fontWeight="700" fill={theme.accentText}>?</text>
    </g>
  );
}

function SegMark({ s: s0, theme, h, rowY, quiet, k = 1 }: { s: Seg; theme: Theme; h: MarkHandlers; rowY: number; quiet: boolean; k?: number }) {
  const s = themedSeg(s0, theme);
  const interactive = !!h.onPick;
  const pick = (id: string, x: number, y: number, top: number = y) => (interactive ? {
    onClick: (e: React.MouseEvent) => h.onPick!(id, { x, y: rowY + y, top: rowY + top }, e.metaKey || e.ctrlKey),
    onMouseEnter: () => h.onEnter?.(id),
    onMouseLeave: () => h.onLeave?.(),
    style: { cursor: 'pointer' },
    role: 'button',
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); h.onPick!(id, { x, y: rowY + y, top: rowY + top }); } },
  } : {});

  switch (s.kind) {
    case 'bar': {
      const sel = !s.compact && ((!!h.selected && s.itemIds.includes(h.selected)) || s.itemIds.some((id) => !!h.multi?.has(id)));
      const r = s.compact ? 3 : 5;
      // Usually takes 6 to 8 weeks, could be sooner: until the shortest it's in progress and could end any day, pale and
      // dashed; the usual window after it is solid.
      const fill = s.style === 'hatched' || s.upTo ? `url(#hatch-${safeId(s.colors.border)})` : s.soft ? `url(#soft-${safeId(s.colors.fill)})` : s.colors.fill;
      // Waiting on blocked work: its own colour inside a red dashed outline (the blocked work itself is filled red).
      // Runs into a release freeze that stops it: an amber outline (red waiting outlines win).
      const stroke = s.waiting ? theme.risk : s.frozen ? theme.watch : s.colors.border;
      const dash = s.waiting ? '4 2.5' : s.style === 'dashed' || s.upTo ? '4 3' : undefined;
      const strokeW = s.waiting || s.frozen ? 2 : 1.5;
      const picked = s.compact ? {} : pick(s.itemIds[0]!, s.x, s.top + s.h, s.top);
      const full = s.full;
      const handlers = full && h.onTip ? {
        ...picked,
        onMouseEnter: () => { if (interactive) h.onEnter?.(s.itemIds[0]!); h.onTip!({ text: full, when: s.when, x: s.x, y: rowY + s.top, w: s.w }); },
        onMouseLeave: () => { if (interactive) h.onLeave?.(); h.onTip!(null); },
      } : picked;
      const drag = !!h.draggable && !s.compact && s.itemIds.length === 1;
      return (
        <g {...handlers} {...(drag ? { 'data-drag': s.itemIds[0], style: { cursor: 'grab' } } : {})} opacity={s.done ? 0.6 : 1} aria-label={s.compact ? undefined : s.tip} aria-hidden={s.compact || undefined}>
          {!quiet && !(s.full && h.onTip) && <title>{s.tip}</title>}
          {sel && <rect x={s.x - 3} y={s.top - 3} width={s.w + 6} height={s.h + 6} rx={r + 2} fill="none" stroke={theme.text} strokeWidth="1.5" />}
          {!!s.upTo && (
            // The usual window: when it's usually done.
            <g style={{ pointerEvents: 'none' }}>
              <rect x={s.x + s.w - 0.75} y={s.top + 0.75} width={s.upTo} height={s.h - 1.5} rx={r} fill={s.colors.fill} stroke={s.colors.border} strokeWidth="1.5" />
              {s.upToLabel && s.upTo >= s.upToLabel.length * 6.2 * k + 10 && (
                <text x={s.x + s.w + s.upTo / 2} y={s.top + s.h / 2 + 4 * k} textAnchor="middle" fontSize={11 * k} fontWeight="600" fill={s.colors.text}>{s.upToLabel}</text>
              )}
            </g>
          )}
          {s.compact
            // Thin bars (a collapsed group's stacked chart) are filled solid; dashed and striped phases a little lighter.
            ? <path d={roundedBar(s.x, s.top, Math.max(1, s.w), s.h, Math.min(6, s.h / 2), s.ends ?? { l: true, r: true })} 
                // Normal work in pale tints (lighter still for dashed and striped phases); problems in strong red.
                fill={s.neutral ? theme.line : s.problem ? s.colors.border : s.style === 'solid' ? s.colors.fill : s.colors.soft}
                stroke={s.neutral || s.problem || s.style === 'solid' ? 'none' : s.colors.border} strokeOpacity="0.5" strokeWidth="1" />
            : s.ends && (!s.ends.l || !s.ends.r)
              // Touching its neighbour: that side is square and sits on the shared edge, so the two borders become one.
              ? <path d={roundedBar(s.x + (s.ends.l ? 0.75 : 0), s.top + 0.75, Math.max(1, s.w - (s.ends.l ? 0.75 : 0) - (s.ends.r ? 0.75 : 0)), s.h - 1.5, r, s.ends)}
                  fill={fill} stroke={stroke} strokeWidth={strokeW} strokeDasharray={dash} />
              : <rect
                  x={s.x + 0.75} y={s.top + 0.75} width={Math.max(1, s.w - 1.5)} height={s.h - 1.5} rx={r}
                  fill={fill} stroke={stroke} strokeWidth={strokeW} strokeDasharray={dash}
                />}
          {s.label && (
            <text x={s.label === '…' ? s.x + s.w / 2 : s.x + 8} textAnchor={s.label === '…' ? 'middle' : undefined} y={s.top + s.h / 2 + 4 * k} fontSize={11 * k} fontWeight="500" fill={s.colors.text} style={{ pointerEvents: 'none' }}
              {...(s.style === 'hatched' || s.upTo ? { stroke: s.colors.fill, strokeWidth: 3, strokeLinejoin: 'round' as const, paintOrder: 'stroke' } : {})}>{s.label}</text>
          )}
          {s.late && (() => {
            const bw = (s.late.length * 6 + 12) * k;
            const bx = s.x + Math.max(2, s.w - bw - 3);
            return (
              <g style={{ pointerEvents: 'none' }}>
                <rect x={bx} y={s.top + s.h / 2 - 8 * k} width={bw} height={16 * k} rx={8 * k} fill={s.blocked ? theme.risk : theme.watch} />
                <text x={bx + bw / 2} y={s.top + s.h / 2 + 3.5 * k} textAnchor="middle" fontSize={10 * k} fontWeight="700" fill="#FFFFFF">{s.late}</text>
              </g>
            );
          })()}
          {!!s.questions && !s.compact && !s.done && <QuestionDot x={s.x + s.w - 1} y={s.top} theme={theme} k={k} />}
          {s.comments > 0 && !s.compact && <circle cx={s.x + s.w - 2} cy={s.top - 1} r="4" fill={theme.text} stroke={theme.surface} strokeWidth="2" />}
          {drag && <rect data-resize="start" x={s.x - 4} y={s.top} width={Math.min(12, s.w / 3 + 4)} height={s.h} fill="transparent" style={{ cursor: 'ew-resize' }} />}
          {drag && <rect data-resize="end" x={s.x + s.w - Math.min(8, s.w / 3)} y={s.top} width={Math.min(8, s.w / 3) + 4} height={s.h} fill="transparent" style={{ cursor: 'ew-resize' }} />}
        </g>
      );
    }
    case 'ms': {
      const sel = h.selected === s.itemId || !!h.multi?.has(s.itemId);
      const half = s.size / 2;
      return (
        // The grey diamonds of a folded group stand for work you can't see, so they can't be dragged.
        <g {...pick(s.itemId, s.cx - half, s.cy + half, s.cy - half)} {...(h.draggable && !s.neutral ? { 'data-drag': s.itemId, style: { cursor: 'grab' } } : {})} opacity={s.done ? 0.6 : 1} aria-label={s.tip}>
          {!quiet && <title>{s.tip}</title>}
          {sel && <rect x={s.cx - half - 3} y={s.cy - half - 3} width={s.size + 6} height={s.size + 6} transform={`rotate(45 ${s.cx} ${s.cy})`} fill="none" stroke={theme.text} strokeWidth="1.5" rx="2" />}
          <rect
            x={s.cx - half} y={s.cy - half} width={s.size} height={s.size} rx="2" transform={`rotate(45 ${s.cx} ${s.cy})`}
            // Fixed (agreed) dates are solid; goals that may move have a dashed outline, and a tentative one is hollow.
            // A launch waiting on blocked work gets a red outline.
            fill={s.neutral ? (s.fixed ? theme.muted : theme.surface) : s.fixed ? s.colors.border : s.tentative ? theme.surface : s.colors.soft} stroke={s.neutral ? theme.muted : s.waiting ? theme.risk : s.colors.border}
            strokeWidth={s.waiting ? 2 : 1.5} strokeDasharray={s.fixed ? undefined : '2.5 2'}
          />
          {s.showLabel && (
            // When lines leave from its right corner, the label sits above them, so they run straight out.
            <text x={s.cx + half + 7 * k + (s.lead ?? 0)} y={s.lead ? s.cy - 4 * k : s.cy + 4 * k} fontSize={11 * k} fontWeight="500" fill={s.colors.text}>
              {s.label}
            </text>
          )}
          {/* In a release freeze: an amber ring round the diamond. */}
          {s.frozen && !s.done && <circle cx={s.cx} cy={s.cy} r={half * 1.5 + 2 * k} fill="none" stroke={theme.watch} strokeWidth={1.75 * k} />}
          {!!s.questions && !s.done && !s.neutral && <QuestionDot x={s.cx + half * 0.9} y={s.cy - half * 0.9} theme={theme} k={k} />}
        </g>
      );
    }
    case 'tail': {
      // Late (amber, red when blocked): a thin line from when it was due to today, ending in a dot (the "+25d" badge sits on the bar).
      const cy = s.top + s.h / 2;
      const c = s.blocked ? theme.risk : theme.watch;
      return (
        <g {...pick(s.itemId, s.x, s.top + s.h, s.top)} aria-label={s.tip}>
          {!quiet && <title>{s.tip}</title>}
          <rect x={s.x} y={s.top} width={s.w} height={s.h} fill="transparent" />
          <line x1={s.x} x2={s.x + s.w} y1={cy} y2={cy} stroke={c} strokeWidth="2" />
          <circle cx={s.x + s.w} cy={cy} r="3" fill={c} />
        </g>
      );
    }
    case 'pill': {
      // A summary bar is tinted by the worst health of the work under it, so problems show without opening it.
      const { fill: color, stroke } = pillColors(s.tone, theme);
      const sel = !!s.pickId && h.selected === s.pickId;
      return (
        <g aria-label={s.tip} {...(s.pickId ? pick(s.pickId, s.x, s.top + s.h, s.top) : h.onPick ? { 'data-pill': '', style: { cursor: 'pointer' } } : {})}>
          {!quiet && <title>{s.tip}</title>}
          {sel && <rect x={s.x - 3} y={s.top - 3} width={s.w + 6} height={s.h + 6} rx={9} fill="none" stroke={theme.text} strokeWidth="1.5" />}
          <rect x={s.x} y={s.top} width={s.w} height={s.h} rx={6} fill={color} stroke={stroke} strokeOpacity="0.6" />
        </g>
      );
    }
    case 'band':
      return (
        <g aria-label={s.tip}>
          {!quiet && <title>{s.tip}</title>}
          {s.variant === 'track'
            ? <rect className="track" x={s.x} y={s.top} width={s.w} height={s.h} rx="7" fill={theme.grid} fillOpacity="0.7" stroke={theme.line} strokeWidth="1" />
            : s.variant === 'window'
              ? <rect x={s.x + 0.75} y={s.top + 0.75} width={s.w - 1.5} height={s.h - 1.5} rx="5" fill={theme.raised} stroke={theme.faint} strokeWidth="1.5" />
              : <rect x={s.x + 0.75} y={s.top + 0.75} width={s.w - 1.5} height={s.h - 1.5} rx="5" fill="none" stroke={theme.faint} strokeWidth="1.5" strokeDasharray="1.5 3" strokeLinecap="round" />}
          {s.label && <text x={s.label === '…' ? s.x + s.w / 2 : s.x + 8} textAnchor={s.label === '…' ? 'middle' : undefined} y={s.top + s.h / 2 + 4 * k} fontSize={11 * k} fill={theme.muted}>{s.label}</text>}
        </g>
      );
    case 'note':
      return s.tone === 'risk'
        // Outlined in the background colour, so a link passing by goes behind the words instead of through them.
        ? <text x={s.x} y={s.y} fontSize={11 * k} fontWeight="600" fill={theme.muted} stroke={theme.bg} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">{s.tip && !quiet && <title>{s.tip}</title>}{s.text}</text>
        : <text x={s.x} y={s.y} fontSize={11 * k} fill={theme.faint}>{s.text}</text>;
  }
}

export function RowMarks({ row, theme, handlers = {}, drag, scale = 1 }: { row: Row; theme: Theme; handlers?: MarkHandlers; drag?: DragState | null; scale?: number }) {
  return (
    <g transform={`translate(0,${row.y})`}>
      {row.segs.map((s0, i) => {
        // While dragging, the dragged bar follows the pointer (its late tail is left out until it lands).
        const dragged = !!drag && segIds(s0, row).includes(drag.id) && (s0.kind === 'bar' || s0.kind === 'ms' || s0.kind === 'tail');
        if (dragged && s0.kind === 'tail') return null;
        const seamed = !!drag?.seam && s0.kind === 'bar' && s0.itemIds.includes(drag.seam);
        const s: Seg = seamed && s0.kind === 'bar' ? { ...s0, x: s0.x + Math.min(drag!.dx, s0.w - 6), w: Math.max(6, s0.w - drag!.dx), late: undefined }
          : dragged && s0.kind === 'bar' && drag!.mode === 'resize' ? { ...s0, w: Math.max(6, s0.w + drag!.dx), late: undefined }
          : dragged && s0.kind === 'bar' && drag!.mode === 'resize-start' ? { ...s0, x: s0.x + Math.min(drag!.dx, s0.w - 6), w: Math.max(6, s0.w - drag!.dx), late: undefined } : s0;
        const shift = dragged && drag!.mode === 'move' ? drag!.dx : 0;
        const lift = dragged ? drag!.dy ?? 0 : 0;
        const rel = handlers.related;
        // The timeframe track behind phases is background and never fades.
        const keep = !(s.kind === 'band' && s.variant === 'track') && !(s.kind === 'note' && s.tone === 'risk');
        const dim = !!rel && keep && !segIds(s, row).some((id) => rel.has(id));
        // In the chain, but two steps or more from the selection.
        const quiet = !dim && !!handlers.near && keep && (s.kind === 'bar' || s.kind === 'ms') && !segIds(s, row).some((id) => handlers.near!.has(id));
        return (
          <g key={i} className={`mark${dragged ? ' dragging' : ''}`} opacity={dim ? 0.18 : quiet ? 0.45 : 1} transform={shift || lift ? `translate(${shift},${lift})` : undefined}>
            <SegMark s={s} theme={theme} h={handlers} rowY={row.y} quiet={!!row.spots && !!handlers.onPick} k={scale} />
          </g>
        );
      })}
      {!drag && row.segs.map((s, i) => {
        // Joined neighbours where the later one waits on the earlier: a dependency dot on the seam, since no line is drawn.
        if (!(s.kind === 'bar' || s.kind === 'ms') || !s.linked) return null;
        const rel = handlers.related;
        const dim = !!rel && !segIds(s, row).some((id) => rel.has(id));
        const x = s.kind === 'bar' ? s.x : s.cx - (s.size / 2) * 1.42;
        const y = s.kind === 'bar' ? s.top + s.h / 2 : s.cy;
        // In the border colour of the timelines it joins.
        const c = themedSeg(s, theme) as typeof s;
        return <circle key={`j${i}`} cx={x} cy={y} r="3" fill={c.colors.border} opacity={dim ? 0.18 : 1} style={{ pointerEvents: 'none' }} />;
      })}
    </g>
  );
}

/** A small arrowhead where a dependency line arrives: it points into the work that waits. */
function Arrow({ end, color, size }: { end: { x: number; y: number; dx: number; dy: number }; color: string; size: number }) {
  const { x, y, dx, dy } = end;
  // Two corners behind the tip, either side of the line.
  const bx = x - dx * size * 1.5, by = y - dy * size * 1.5;
  const px = -dy * size, py = dx * size;
  return <path d={`M${x} ${y} L${bx + px} ${by + py} L${bx - px} ${by - py} Z`} fill={color} stroke="none" />;
}

/** How a link stands: its input is done, blocked, ends too late for the work that waits (late), leaves two days or less (tight), or is fine. */
export type DepTone = 'done' | 'blocked' | 'late' | 'tight' | 'ok';
export function depTone(d: { blocked: boolean; slack?: number; done?: boolean }): DepTone {
  if (d.done) return 'done';
  if (d.blocked) return 'blocked';
  if (d.slack !== undefined && d.slack < 0) return 'late';
  if (d.slack !== undefined && d.slack <= 2) return 'tight';
  return 'ok';
}
/** What the line says about the gap: "12d" to spare, "3d late", or "done". */
export function slackText(d: { slack?: number; done?: boolean }): string | null {
  if (d.done) return 'done';
  if (d.slack === undefined) return null;
  return d.slack < 0 ? `${-d.slack}d late` : `${d.slack}d`;
}

/**
 * Dependency lines. Drawn in two layers: the highlighted chain ("over") goes on top of the bars so faded bars never
 * cover it; everything else ("under") stays beneath them. A link between far-apart goals is drawn as a stub at each end
 * with a chip naming the other end (clicking it goes there), unless every line is asked for. Labels and chips go in a
 * layer of their own ("labels") above every line, so no line ever crosses one; without a layer they're drawn last.
 */
export function DepLines({ layout, theme, focus, peek, all, related, near, layer, onJump }: { layout: Layout; theme: Theme; focus?: string | null; peek?: string | null; all?: boolean; related?: Set<string> | null; near?: Set<string> | null; layer?: 'under' | 'over' | 'labels'; onJump?: (id: string) => void }) {
  // A link is part of the chain when both its ends are. Hovering (peek) shows a phase's own links without fading anything.
  const inChain = (d: { from: string; to: string }) => !!related && related.has(d.from) && related.has(d.to);
  const peeked = (d: { from: string; to: string }) => !!peek && (d.from === peek || d.to === peek);
  /** The selected (or hovered) work's own links: drawn a little heavier than the rest of its chain, with the days to spare on them. */
  const own = peek ?? focus ?? null;
  const direct = (d: { from: string; to: string }) => !!own && (d.from === own || d.to === own);
  const isHot = (d: { from: string; to: string }) => inChain(d) || peeked(d) || (!related && !!focus && (d.from === focus || d.to === focus));
  const shown = layout.deps.filter((d) => !d.touching && !d.hidden && (all || inChain(d) || peeked(d) || (focus && (d.from === focus || d.to === focus)))
    && (!layer || layer === 'labels' || (layer === 'over') === isHot(d)));
  const k = layout.scale;
  const STUB = 16 * k;
  /** A chip naming the other end of a far link, beside the point (x, y), on the side the line comes from or goes to. */
  const chip = (key: string, x: number, y: number, dx: number, dy: number, text: string, c: string, target: string, above = false) => {
    const w = text.length * 5.7 * k + 14 * k, h = 18 * k;
    // Carries on the way the line heads. Leaving sideways, it sits just above the line, clear of the label beside the work.
    const cx = dx > 0.5 ? x + w / 2 : dx < -0.5 ? x - w / 2 : x;
    const cy = dy > 0.5 ? y + h / 2 : dy < -0.5 ? y - h / 2 : above ? y - h / 2 - 7 * k : y;
    return (
      <g key={key} role={onJump ? 'button' : undefined} aria-label={onJump ? `Go to ${text}` : undefined} tabIndex={onJump ? 0 : undefined}
        style={{ pointerEvents: onJump ? 'auto' : 'none', cursor: onJump ? 'pointer' : undefined }}
        onClick={onJump ? (e) => { e.stopPropagation(); onJump(target); } : undefined}
        onKeyDown={onJump ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onJump(target); } } : undefined}>
        <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={h / 2} fill={theme.surface} stroke={c} strokeWidth="1" />
        <text x={cx} y={cy + 3.6 * k} textAnchor="middle" fontSize={10.5 * k} fontWeight="600" fill={theme.text} stroke="none">{text}</text>
      </g>
    );
  };
  /** Where days-to-spare labels already sit. */
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
  // Lines into the selected work that join before it: how many, by the arrowhead.
  const joined = new Map<string, { n: number; end: NonNullable<(typeof shown)[number]['end']> }>();
  for (const d of shown) {
    if (!own || d.to !== own || !d.end || (d.far && !all)) continue;
    const key = `${Math.round(d.end.x)},${Math.round(d.end.y)}`;
    const j = joined.get(key);
    joined.set(key, { n: (j?.n ?? 0) + 1, end: d.end });
  }
  const drawn = shown.map((d): { line: ReactNode; labels: ReactNode } => {
        const hot = isHot(d);
        const tone = depTone(d);
        // Colour only where there is something to act on: too late or blocked in red, no room to spare in amber.
        const faded = !!related && !inChain(d) && !peeked(d);
        // The selection's chain beyond its own links, two steps or more away: quieter and plainer, a thin grey line
        // with no colour for late or tight and no days, so the selection's own links are what reads.
        const beyond = !faded && !!near && !!focus && inChain(d) && d.from !== focus && d.to !== focus && !peeked(d);
        const c = beyond ? theme.muted : tone === 'late' || tone === 'blocked' ? theme.risk : tone === 'tight' ? theme.watch : tone === 'done' ? theme.faint : hot ? theme.text : theme.faint;
        const dash = tone === 'blocked' && !beyond ? '5 4' : undefined;
        if (d.far && !all && d.end) {
          const { end, far } = d;
          const s = far.start;
          const gap = slackText(d);
          return {
            line: (
              <g key={`${d.from}-${d.to}`} stroke={c} opacity={faded ? 0.18 : beyond ? 0.3 : 1}>
                <path d={`M${end.x - end.dx * STUB} ${end.y - end.dy * STUB}L${end.x} ${end.y}`} strokeWidth={direct(d) ? 2 : undefined} strokeDasharray={dash} />
                <Arrow end={end} color={c} size={4.6} />
                <path d={`M${s.x} ${s.y}L${s.x + s.dx * STUB} ${s.y + s.dy * STUB}`} strokeWidth={direct(d) ? 2 : undefined} strokeDasharray={dash} />
              </g>
            ),
            labels: beyond ? null : (
              <g key={`${d.from}-${d.to}`} stroke={c} opacity={faded ? 0.18 : 1}>
              {chip('in', end.x - end.dx * (STUB + 2), end.y - end.dy * (STUB + 2), -end.dx, -end.dy, `${far.fromLabel}${gap ? ` · ${gap}` : ''}`, c, d.from)}
              {chip('out', s.x + s.dx * (STUB + 2), s.y + s.dy * (STUB + 2), s.dx, s.dy, `→ ${far.toLabel}`, c, d.to, true)}
              </g>
            ),
          };
        }
        // Finished work needs no label: its grey bar says so, and the label would only cover the next bar's name.
        let label = hot && direct(d) && d.mid && !d.done ? slackText(d) : null;
        const w = label ? (label.length * 5.6 + 10) * k : 0;
        // Lines that share a stretch would stack their labels: the first one placed there stays, the phase card lists them all.
        if (label && d.mid) {
          const box = { x: d.mid.x - w / 2, y: d.mid.y - 8 * k, w, h: 16 * k };
          if (placed.some((b) => box.x < b.x + b.w + 2 && box.x + box.w + 2 > b.x && box.y < b.y + b.h + 2 && box.y + box.h + 2 > b.y)) label = null;
          else placed.push(box);
        }
        return {
          line: (
            <g key={`${d.from}-${d.to}`} stroke={c} opacity={faded ? 0.18 : beyond ? 0.3 : hot ? 1 : 0.6}>
              <path d={d.d} strokeWidth={direct(d) ? 2 : undefined} strokeDasharray={dash} />
              {/* One size for every arrowhead: the selection's own links stand out by their heavier line alone. */}
              {d.end && <Arrow end={d.end} color={c} size={4.6} />}
            </g>
          ),
          labels: label && d.mid ? (
              <g key={`${d.from}-${d.to}`} stroke={c} opacity={faded ? 0.18 : hot ? 1 : 0.6}>
                <rect x={d.mid.x - w / 2} y={d.mid.y - 8 * k} width={w} height={16 * k} rx={8 * k} fill={theme.surface} stroke={c} strokeWidth="1" />
                <text x={d.mid.x} y={d.mid.y + 3.6 * k} textAnchor="middle" fontSize={10 * k} fontWeight="600" fill={tone === 'done' ? theme.muted : theme.text} stroke="none">{label}</text>
              </g>
          ) : null,
        };
      });
  const lines = layer === 'labels' ? null : drawn.map((x) => x.line);
  const labels = layer === 'under' || layer === 'over' ? null : (<>
      {drawn.map((x) => x.labels)}
      {[...joined.values()].filter((j) => j.n >= 3).map((j) => {
        // "5 in", just before the arrowhead, beside the line.
        const { x, y, dx, dy } = j.end;
        const text = `${j.n} in`;
        const w = text.length * 5.8 * k + 10 * k, h = 15 * k;
        const cx = x - dx * 24 * k + (dy !== 0 ? w / 2 + 6 * k : 0);
        const cy = y - dy * 24 * k - (dx !== 0 ? h / 2 + 5 * k : 0);
        return (
          <g key={`n${x},${y}`}>
            <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={h / 2} fill={theme.accent} stroke="none" />
            <text x={cx} y={cy + 3.4 * k} textAnchor="middle" fontSize={9.5 * k} fontWeight="700" fill={theme.accentText} stroke="none">{text}</text>
          </g>
        );
      })}
  </>);
  return (
    <g fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }}>
      {lines}
      {labels}
    </g>
  );
}

export function Grid({ layout, theme, onFreeze }: { layout: Layout; theme: Theme; /** Click a freeze's name to edit it. */ onFreeze?: (line: number) => void }) {
  return (
    <g>
      {/* Company view: a plan's heading runs across the chart as a band. */}
      {layout.rows.filter((r) => r.kind === 'section').map((r) => (
        <g key={r.key}>
          <rect x={0} y={r.y} width={layout.width} height={r.h} fill={theme.hover} />
          {r.y > 0 && <line x1={0} x2={layout.width} y1={r.y + 0.5} y2={r.y + 0.5} stroke={theme.line} />}
        </g>
      ))}
      {layout.months.map((m) => <line key={m.x} x1={m.x} x2={m.x} y1={0} y2={layout.height} stroke={theme.grid} />)}
      {(layout.yearMarks ?? []).map((m) => <line key={`y${m.year}`} x1={m.x} x2={m.x} y1={0} y2={layout.height} stroke={theme.faint} strokeWidth="1.5" strokeDasharray="5 4" />)}
      {/* Release freezes: quiet, behind the work; their names are drawn over it (FreezeLabels). */}
      {(layout.freezes ?? []).length > 0 && (
        <defs>
          <pattern id="freeze-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="1.5" height="8" fill={theme.faint} opacity="0.22" />
          </pattern>
        </defs>
      )}
      {(layout.freezes ?? []).map((f, i) => {
        const k = layout.scale ?? 1;
        const h = Math.max(4, f.h);
        return (
          <g key={`f${i}`} aria-label={f.tip}>
            <title>{f.tip}</title>
            <rect x={f.x + 0.5} y={f.top + 0.5} width={Math.max(1, f.w - 1)} height={h - 1} rx={Math.min(8, f.w / 2)} fill={theme.faint} fillOpacity="0.05" stroke={theme.faint} strokeOpacity="0.55" strokeDasharray="4 3" />
            <rect x={f.x + 0.5} y={f.top + 0.5} width={Math.max(1, f.w - 1)} height={h - 1} rx={Math.min(8, f.w / 2)} fill="url(#freeze-hatch)" />
          </g>
        );
      })}
    </g>
  );
}

/** Release freezes' names, over the work so a bar running through the freeze never hides them. */
export function FreezeLabels({ layout, theme, onFreeze }: { layout: Layout; theme: Theme; onFreeze?: (line: number) => void }) {
  return (
    <g>
      {(layout.freezes ?? []).map((f, i) => {
        const k = layout.scale ?? 1;
        const h = Math.max(4, f.h);
        const { x: tx, y: ly, anchor, hitX, hitW, h: block } = f.label;
        return (
          <g key={`fl${i}`}>
            {h >= block && (
              <g {...(onFreeze ? {
                role: 'button', tabIndex: 0, 'aria-label': `Edit ${f.tip.split(' · ')[0]}`, style: { cursor: 'pointer' },
                onClick: (e: React.MouseEvent) => { e.stopPropagation(); onFreeze(f.line); },
                onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFreeze(f.line); } },
              } : { style: { pointerEvents: 'none' } })}>
                {onFreeze && <rect x={hitX} y={ly} width={hitW} height={block} fill="transparent" />}
                {f.lines.map((l, j) => (
                  <text key={j} x={tx} y={ly + (12 + j * 13) * k} textAnchor={anchor} fontSize={11 * k} fill={theme.muted} stroke={theme.bg} strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">{l}</text>
                ))}
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}
