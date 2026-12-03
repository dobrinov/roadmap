import type { ReactElement } from 'react';
import type { Doc } from '@gantt/core';
import { formatLong, docToday, phaseColors } from '@gantt/core';
import { fitLabel, type Layout } from './layout';
import { DepLines, FreezeLabels, Grid, MarkDefs, RowMarks, pillColors } from './Marks';
import { type Theme, themedColors, toneColor } from './theme';

export interface ChartSvgProps {
  doc: Doc;
  layout: Layout;
  theme: Theme;
  /** Draws a title block with the plan name, brand and logo. */
  header?: boolean;
  logo?: string | null;
  legend?: boolean;
  dependencies?: boolean;
  todayLine?: boolean;
  labelWidth?: number;
  scale?: number;
  transparent?: boolean;
  /** Room to the right of the timeline for labels of launches near its end. */
  padRight?: number;
  /** Phases switched off in the view: left out of the legend too. */
  hiddenPhases?: Record<string, boolean>;
}

const HEADER_H = 72;
const MONTHS_H = 32;
const LEGEND_H = 36;
const PAD = 24;

type KeyEntry = { name: string; mark: ReactElement; w: number };

/**
 * The legend for a picture of the plan, which can't be hovered: each phase's colour, then what the marks mean,
 * only for the marks this picture uses (agreed and goal dates, tentative, soft ends, late, blocked, open questions,
 * health colours).
 */
function legendEntries(doc: Doc, layout: Layout, theme: Theme, hidden: Record<string, boolean>): KeyEntry[] {
  // Only the phases this picture shows (a selection, or with some phases switched off, leaves the rest out).
  const drawn = new Set(layout.rows.flatMap((r) => r.segs.flatMap((g) => (g.kind === 'bar' && !g.compact && !g.neutral ? g.itemIds : g.kind === 'ms' && !g.neutral && g.showLabel ? [g.itemId] : []))));
  const used = new Set(doc.items.filter((it) => drawn.has(it.id)).map((it) => it.phase));
  const out: KeyEntry[] = doc.phases.filter((p) => used.has(p.id) && !hidden[p.id]).map((p) => {
    const c = themedColors(phaseColors(p.color), theme);
    return p.style === 'milestone'
      ? { name: p.name, w: 14, mark: <rect x={3} y={2} width={9} height={9} rx={1} transform="rotate(45 7.5 6.5)" fill={c.fill} stroke={c.border} /> }
      : { name: p.name, w: 22, mark: <rect x={0} y={1} width={22} height={11} rx={3} fill={p.style === 'hatched' ? c.soft : c.fill} stroke={c.border} strokeDasharray={p.style === 'dashed' ? '3 2' : undefined} /> };
  });
  const segs = layout.rows.flatMap((r) => r.segs);
  const ms = segs.filter((g): g is Extract<typeof g, { kind: 'ms' }> => g.kind === 'ms' && !g.neutral);
  const bars = segs.filter((g): g is Extract<typeof g, { kind: 'bar' }> => g.kind === 'bar' && !g.neutral);
  const diamond = (fill: string, dash?: string) => <rect x={3} y={2} width={9} height={9} rx={1} transform="rotate(45 7.5 6.5)" fill={fill} stroke={theme.muted} strokeWidth={1.3} strokeDasharray={dash} />;
  const bar = (o: { fill: string; stroke: string; dash?: string; width?: number }) => <rect x={0} y={1} width={22} height={11} rx={3} fill={o.fill} stroke={o.stroke} strokeWidth={o.width ?? 1} strokeDasharray={o.dash} />;
  if (ms.some((g) => g.fixed)) out.push({ name: 'Agreed date', w: 14, mark: diamond(theme.muted) });
  if (ms.some((g) => !g.fixed && !g.tentative)) out.push({ name: 'Goal date, may move', w: 14, mark: diamond(theme.hover, '2 1.6') });
  if (ms.some((g) => g.tentative && !g.fixed)) out.push({ name: 'Tentative (?)', w: 14, mark: diamond(theme.bg, '2 1.6') });
  if (bars.some((g) => g.soft)) {
    out.push({ name: 'Soft end', w: 22, mark: <g><defs><linearGradient id="key-soft"><stop offset="0.4" stopColor={theme.muted} stopOpacity="0.5" /><stop offset="1" stopColor={theme.muted} stopOpacity="0" /></linearGradient></defs><rect x={0} y={1} width={22} height={11} rx={3} fill="url(#key-soft)" /></g> });
  }
  if (bars.some((g) => g.late) || segs.some((g) => g.kind === 'tail')) {
    out.push({ name: 'Late', w: 22, mark: <g><line x1={0} x2={18} y1={6.5} y2={6.5} stroke={theme.watch} strokeWidth="2" /><circle cx={18} cy={6.5} r="3" fill={theme.watch} /></g> });
  }
  if (bars.some((g) => g.blocked)) out.push({ name: 'Blocked', w: 22, mark: bar({ fill: theme.riskSoft, stroke: theme.risk }) });
  if (segs.some((g) => (g.kind === 'bar' || g.kind === 'ms') && g.waiting)) out.push({ name: 'Waiting on blocked work', w: 22, mark: bar({ fill: theme.surface, stroke: theme.risk, dash: '4 2.5', width: 1.5 }) });
  if (segs.some((g) => (g.kind === 'bar' || g.kind === 'ms') && g.questions && !g.done)) {
    out.push({ name: 'Open questions', w: 14, mark: <g><circle cx={7} cy={6.5} r={6} fill={theme.accent} /><text x={7} y={9.5} textAnchor="middle" fontSize="8.5" fontWeight="700" fill={theme.accentText}>?</text></g> });
  }
  if (layout.freezes?.length) {
    out.push({ name: 'Release freeze', w: 22, mark: <rect x={0.5} y={1} width={21} height={11} rx={3} fill={theme.faint} fillOpacity="0.08" stroke={theme.faint} strokeOpacity="0.7" strokeDasharray="3 2" /> });
  }
  if (ms.some((g) => g.frozen && !g.done)) {
    out.push({ name: 'Launch in a freeze', w: 14, mark: <g><circle cx={7.5} cy={6.5} r={6} fill="none" stroke={theme.watch} strokeWidth="1.5" />{diamond(theme.hover, '2 1.6')}</g> });
  }
  const tones = new Set(segs.flatMap((g) => (g.kind === 'pill' ? [g.tone] : [])));
  if (tones.has('ok')) out.push({ name: 'On track', w: 22, mark: bar(pillColors('ok', theme)) });
  if (tones.has('watch')) out.push({ name: 'Needs watching', w: 22, mark: bar(pillColors('watch', theme)) });
  if (tones.has('risk')) out.push({ name: 'At risk', w: 22, mark: bar(pillColors('risk', theme)) });
  return out;
}

const KEY_ROW = 22;

/** Lays legend entries out in rows that fit `width`. */
function legendRows(entries: KeyEntry[], width: number): Array<Array<KeyEntry & { x: number }>> {
  const rows: Array<Array<KeyEntry & { x: number }>> = [[]];
  let x = 0;
  for (const e of entries) {
    const w = e.w + 8 + e.name.length * 6.4 + 18;
    if (x > 0 && x + w > width) { rows.push([]); x = 0; }
    rows[rows.length - 1]!.push({ ...e, x });
    x += w;
  }
  return rows.filter((r) => r.length);
}

/** A self-contained SVG of the whole plan (used for SVG/PNG export, embeds and slides). */
export function ChartSvg(props: ChartSvgProps) {
  const { doc, layout, theme, header = true, legend = true, dependencies = true, todayLine = true, labelWidth = 260, scale = 1, logo } = props;
  const top = PAD + (header ? HEADER_H : 0);
  const chartTop = top + MONTHS_H;
  const width = PAD * 2 + labelWidth + layout.width + (props.padRight ?? 0);
  const keyRows = legend ? legendRows(legendEntries(doc, layout, theme, props.hiddenPhases ?? {}), width - PAD * 2) : [];
  const height = chartTop + layout.height + (keyRows.length ? LEGEND_H - KEY_ROW + keyRows.length * KEY_ROW + 8 : 0) + PAD;
  const title = doc.title ?? 'Plan';
  const brand = doc.brand.name;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`}
      fontFamily={theme.font} role="img" aria-label={title}>
      <MarkDefs layout={layout} theme={theme} />
      {!props.transparent && <rect width={width} height={height} fill={theme.bg} />}
      {header && (
        <g>
          {logo && <image href={logo} x={PAD} y={PAD} height="36" width="36" preserveAspectRatio="xMinYMid meet" />}
          <text x={PAD + (logo ? 48 : 0)} y={PAD + 18} fontSize="20" fontWeight="600" fill={theme.text}>{title}</text>
          <text x={PAD + (logo ? 48 : 0)} y={PAD + 38} fontSize="12" fill={theme.muted}>
            {[brand, `As of ${formatLong(docToday(doc))}`].filter(Boolean).join(' · ')}
          </text>
        </g>
      )}
      <g transform={`translate(${PAD + labelWidth},${top})`}>
        {layout.months.map((m) => (
          <text key={m.x} x={m.x + 8} y={20} fontSize="11" fontWeight="500" fill={m.current ? theme.text : theme.faint}>{m.label}</text>
        ))}
        {layout.yearMarks.map((m) => (
          <text key={`y${m.year}`} x={m.x + 5} y={6} fontSize="10" fontWeight="600" fill={theme.text}>{m.year}</text>
        ))}
      </g>
      <g transform={`translate(${PAD},${chartTop})`}>
        {layout.rows.map((r, i) => (
          <g key={r.key} transform={`translate(0,${r.y})`}>
            {r.kind === 'section' && <rect x={0} y={0} width={labelWidth} height={r.h} fill={theme.hover} />}
            {(r.kind === 'vision' || r.kind === 'section') && i > 0 && layout.rows[i - 1]?.kind !== 'section' && <line x1={0} x2={labelWidth + layout.width} y1={0} y2={0} stroke={theme.line} />}
            <text x={8 + r.depth * 16} y={(r.kind === 'initiative' ? Math.min(r.h, 36) : r.h) / 2 + 4} fontSize={r.kind === 'section' ? 14 : r.kind === 'vision' ? 13 : 12} fontWeight={r.kind === 'section' ? 700 : r.kind === 'vision' ? 600 : 400}
              fill={r.undecided ? theme.muted : r.kind === 'task' ? theme.muted : theme.text}>
              {fitLabel(r.title, labelWidth - 28 - r.depth * 16, r.kind === 'section' ? 14 : r.kind === 'vision' ? 13 : 12)}
            </text>
            {r.status && (r.status.tone === 'risk' || r.status.tone === 'watch') && (
              <circle cx={labelWidth - 14} cy={r.h / 2} r="3.5" fill={toneColor(theme, r.status.tone)} />
            )}
          </g>
        ))}
      </g>
      <g transform={`translate(${PAD + labelWidth},${chartTop})`}>
        <Grid layout={layout} theme={theme} />
        {dependencies && <DepLines layout={layout} theme={theme} all />}
        {layout.rows.map((r) => <RowMarks key={r.key} row={r} theme={theme} scale={layout.scale} />)}
        <FreezeLabels layout={layout} theme={theme} />
        {todayLine && layout.todayX !== null && (
          <g>
            <line x1={layout.todayX} x2={layout.todayX} y1={-MONTHS_H + 24} y2={layout.height} stroke={theme.text} strokeWidth="1" />
          </g>
        )}
      </g>
      {keyRows.length > 0 && (
        <g transform={`translate(${PAD},${chartTop + layout.height + 20})`} fontSize="11" fill={theme.muted}>
          {keyRows.flatMap((row, i) => row.map((e) => (
            <g key={e.name} transform={`translate(${e.x},${i * KEY_ROW})`}>
              {e.mark}
              <text x={e.w + 8} y={11}>{e.name}</text>
            </g>
          )))}
        </g>
      )}
    </svg>
  );
}
