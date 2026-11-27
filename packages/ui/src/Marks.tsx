import type { Layout, Row, Seg } from './layout';
import type { Theme } from './theme';

export interface MarkHandlers {
  selected?: string | null;
  onPick?: (itemId: string, anchor: { x: number; y: number }) => void;
  onEnter?: (itemId: string) => void;
  onLeave?: () => void;
}

const safeId = (s: string) => s.replace(/[^a-zA-Z0-9]/g, '');

/** <defs> for hatched fills and soft (fading) ends, one per colour in use. */
export function MarkDefs({ layout }: { layout: Layout }) {
  const hatch = new Map<string, { fill: string; border: string }>();
  const soft = new Map<string, string>();
  for (const r of layout.rows) for (const s of r.segs) {
    if (s.kind === 'bar' && s.style === 'hatched') hatch.set(safeId(s.colors.border), s.colors);
    if (s.kind === 'bar' && s.soft) soft.set(safeId(s.colors.fill), s.colors.fill);
  }
  return (
    <defs>
      {[...hatch].map(([id, c]) => (
        <pattern key={id} id={`hatch-${id}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="7" height="7" fill={c.fill} />
          <rect width="2" height="7" fill={c.border} opacity="0.45" />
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

function Lock({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g transform={`translate(${x},${y})`} aria-hidden="true">
      <rect x="0" y="3.5" width="7" height="5.5" rx="1" fill={color} />
      <path d="M1.5 3.6V2.5a2 2 0 0 1 4 0v1.1" fill="none" stroke={color} strokeWidth="1.2" />
    </g>
  );
}

function SegMark({ s, theme, h, rowY }: { s: Seg; theme: Theme; h: MarkHandlers; rowY: number }) {
  const interactive = !!h.onPick;
  const pick = (id: string, x: number, y: number) => (interactive ? {
    onClick: () => h.onPick!(id, { x, y: rowY + y }),
    onMouseEnter: () => h.onEnter?.(id),
    onMouseLeave: () => h.onLeave?.(),
    style: { cursor: 'pointer' },
    role: 'button',
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); h.onPick!(id, { x, y: rowY + y }); } },
  } : {});

  switch (s.kind) {
    case 'bar': {
      const sel = !s.compact && !!h.selected && s.itemIds.includes(h.selected);
      const r = s.compact ? 3 : 5;
      const fill = s.style === 'hatched' ? `url(#hatch-${safeId(s.colors.border)})` : s.soft ? `url(#soft-${safeId(s.colors.fill)})` : s.colors.fill;
      const handlers = s.compact ? {} : pick(s.itemIds[0]!, s.x, s.top + s.h);
      return (
        <g {...handlers} opacity={s.done ? 0.6 : 1} aria-label={s.compact ? undefined : s.tip} aria-hidden={s.compact || undefined}>
          <title>{s.tip}</title>
          {sel && <rect x={s.x - 3} y={s.top - 3} width={s.w + 6} height={s.h + 6} rx={r + 2} fill="none" stroke={theme.text} strokeWidth="1.5" />}
          <rect
            x={s.x + 0.75} y={s.top + 0.75} width={Math.max(1, s.w - 1.5)} height={s.h - 1.5} rx={r}
            fill={fill} stroke={s.colors.border} strokeWidth="1.5" strokeDasharray={s.style === 'dashed' ? '4 3' : undefined}
          />
          {s.fixed && !s.compact && s.w > 26 && <Lock x={s.x + s.w - 13} y={s.top + s.h / 2 - 5} color={s.colors.text} />}
          {s.label && (
            <text x={s.x + 8} y={s.top + s.h / 2 + 4} fontSize="11" fontWeight="500" fill={s.colors.text} style={{ pointerEvents: 'none' }}>{s.label}</text>
          )}
          {s.comments > 0 && !s.compact && <circle cx={s.x + s.w - 2} cy={s.top - 1} r="4" fill={theme.text} stroke={theme.surface} strokeWidth="2" />}
        </g>
      );
    }
    case 'ms': {
      const sel = h.selected === s.itemId;
      const half = s.size / 2;
      return (
        <g {...pick(s.itemId, s.cx, s.cy + half)} opacity={s.done ? 0.6 : 1} aria-label={s.tip}>
          <title>{s.tip}</title>
          {sel && <rect x={s.cx - half - 3} y={s.cy - half - 3} width={s.size + 6} height={s.size + 6} transform={`rotate(45 ${s.cx} ${s.cy})`} fill="none" stroke={theme.text} strokeWidth="1.5" rx="2" />}
          <rect
            x={s.cx - half} y={s.cy - half} width={s.size} height={s.size} rx="2" transform={`rotate(45 ${s.cx} ${s.cy})`}
            fill={s.tentative ? theme.surface : s.colors.fill} stroke={s.fixed ? theme.text : s.colors.border}
            strokeWidth={s.fixed ? 2 : 1.5} strokeDasharray={s.tentative ? '3 2' : undefined}
          />
          {s.showLabel && (
            <text x={s.cx + half + 7} y={s.cy + 4} fontSize="11" fontWeight="500" fill={s.colors.border} style={{ pointerEvents: 'none' }}>
              {s.label}
            </text>
          )}
          {s.fixed && s.showLabel && <Lock x={s.cx + half + 9 + s.label.length * 6.2} y={s.cy - 5} color={theme.muted} />}
        </g>
      );
    }
    case 'tail':
      return (
        <g {...pick(s.itemId, s.x, s.top + s.h)} aria-label={s.tip}>
          <title>{s.tip}</title>
          <path d={`M${s.x} ${s.top + 0.75} H${s.x + s.w - 5} Q${s.x + s.w - 0.75} ${s.top + 0.75} ${s.x + s.w - 0.75} ${s.top + 5} V${s.top + s.h - 5} Q${s.x + s.w - 0.75} ${s.top + s.h - 0.75} ${s.x + s.w - 5} ${s.top + s.h - 0.75} H${s.x}`}
            fill="none" stroke={theme.risk} strokeWidth="1.5" strokeDasharray="4 3" />
          {s.label && <text x={s.x + 8} y={s.top + s.h / 2 + 4} fontSize="11" fontWeight="500" fill={theme.risk} style={{ pointerEvents: 'none' }}>{s.label}</text>}
        </g>
      );
    case 'pill': {
      const color = s.tone === 'risk' ? theme.riskSoft : s.tone === 'watch' ? theme.watchSoft : theme.grid;
      const stroke = s.tone === 'risk' ? theme.risk : s.tone === 'watch' ? theme.watch : 'transparent';
      const sel = !!s.pickId && h.selected === s.pickId;
      return (
        <g aria-label={s.tip} {...(s.pickId ? pick(s.pickId, s.x, s.top + s.h) : {})}>
          <title>{s.tip}</title>
          {sel && <rect x={s.x - 3} y={s.top - 3} width={s.w + 6} height={s.h + 6} rx={s.h / 2 + 3} fill="none" stroke={theme.text} strokeWidth="1.5" />}
          <rect x={s.x} y={s.top} width={s.w} height={s.h} rx={s.h / 2} fill={s.tone === 'ok' || s.tone === 'done' ? (theme.dark ? '#2A2A2E' : '#E4E4E7') : color} stroke={stroke} strokeOpacity="0.6" />
        </g>
      );
    }
    case 'band':
      return (
        <g aria-label={s.tip}>
          <title>{s.tip}</title>
          <rect x={s.x + 0.75} y={s.top + 0.75} width={s.w - 1.5} height={s.h - 1.5} rx="5" fill="none" stroke={theme.faint} strokeWidth="1.5" strokeDasharray="1.5 3" strokeLinecap="round" />
          {s.label && <text x={s.x + 8} y={s.top + s.h / 2 + 4} fontSize="11" fill={theme.muted}>{s.label}</text>}
        </g>
      );
    case 'note':
      return <text x={s.x} y={s.y} fontSize="11" fill={theme.faint}>{s.text}</text>;
  }
}

export function RowMarks({ row, theme, handlers = {} }: { row: Row; theme: Theme; handlers?: MarkHandlers }) {
  return (
    <g transform={`translate(0,${row.y})`}>
      {row.segs.map((s, i) => <SegMark key={i} s={s} theme={theme} h={handlers} rowY={row.y} />)}
    </g>
  );
}

export function DepLines({ layout, theme, focus, all }: { layout: Layout; theme: Theme; focus?: string | null; all?: boolean }) {
  const shown = layout.deps.filter((d) => all || (focus && (d.from === focus || d.to === focus)));
  return (
    <g fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }}>
      {shown.map((d) => {
        const hot = !!focus && (d.from === focus || d.to === focus);
        const c = hot ? theme.text : theme.faint;
        return (
          <g key={`${d.from}-${d.to}`} stroke={c} opacity={hot ? 1 : 0.6}>
            <path d={d.d} />
            <path d={d.arrow} />
          </g>
        );
      })}
    </g>
  );
}

export function Grid({ layout, theme }: { layout: Layout; theme: Theme }) {
  return (
    <g>
      {layout.months.map((m) => <line key={m.x} x1={m.x} x2={m.x} y1={0} y2={layout.height} stroke={theme.grid} />)}
    </g>
  );
}
