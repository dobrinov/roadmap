import type { Doc, Phase } from '@gantt/core';
import { formatLong, docToday, phaseColors } from '@gantt/core';
import { fitLabel, type Layout } from './layout';
import { DepLines, Grid, MarkDefs, RowMarks, pillColors } from './Marks';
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
}

const HEADER_H = 72;
const MONTHS_H = 32;
const LEGEND_H = 36;
const PAD = 24;

function legendItems(phases: Phase[], theme: Theme) {
  return phases.map((p) => ({ p, c: themedColors(phaseColors(p.color), theme) }));
}

/**
 * Legend entries for colours that aren't phases, only when the picture uses them: health-tinted summary bars
 * (company view, Q view) and work waiting on something blocked.
 */
function statusKey(layout: Layout, theme: Theme): Array<{ name: string; fill: string; stroke: string; dash?: string }> {
  const segs = layout.rows.flatMap((r) => r.segs);
  const tones = new Set(segs.flatMap((s) => (s.kind === 'pill' ? [s.tone] : [])));
  const out: Array<{ name: string; fill: string; stroke: string; dash?: string }> = [];
  if (tones.has('ok')) out.push({ name: 'On track', ...pillColors('ok', theme) });
  if (tones.has('watch')) out.push({ name: 'Needs watching', ...pillColors('watch', theme) });
  if (tones.has('risk')) out.push({ name: 'At risk', ...pillColors('risk', theme) });
  if (segs.some((s) => (s.kind === 'bar' || s.kind === 'ms') && s.waiting)) out.push({ name: 'Waiting on blocked work', fill: theme.surface, stroke: theme.risk, dash: '4 2.5' });
  return out;
}

/** A self-contained SVG of the whole plan (used for SVG/PNG export, embeds and slides). */
export function ChartSvg(props: ChartSvgProps) {
  const { doc, layout, theme, header = true, legend = true, dependencies = true, todayLine = true, labelWidth = 260, scale = 1, logo } = props;
  const top = PAD + (header ? HEADER_H : 0);
  const chartTop = top + MONTHS_H;
  const width = PAD * 2 + labelWidth + layout.width + (props.padRight ?? 0);
  const height = chartTop + layout.height + (legend ? LEGEND_H + 8 : 0) + PAD;
  const title = doc.title ?? 'Plan';
  const brand = doc.brand.name;
  let lx = PAD + labelWidth;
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
        {todayLine && layout.todayX !== null && (
          <g>
            <line x1={layout.todayX} x2={layout.todayX} y1={-MONTHS_H + 24} y2={layout.height} stroke={theme.text} strokeWidth="1" />
          </g>
        )}
      </g>
      {legend && (
        <g transform={`translate(${PAD},${chartTop + layout.height + 20})`} fontSize="11" fill={theme.muted}>
          {legendItems(doc.phases, theme).map(({ p, c }) => {
            const x = lx - PAD - labelWidth;
            const w = p.style === 'milestone' ? 14 : 22;
            lx += w + 10 + p.name.length * 6.4 + 18;
            return (
              <g key={p.id} transform={`translate(${x + labelWidth},0)`}>
                {p.style === 'milestone'
                  ? <rect x={3} y={2} width={9} height={9} transform="rotate(45 7.5 6.5)" fill={c.fill} />
                  : <rect x={0} y={1} width={22} height={11} rx={3} fill={p.style === 'hatched' ? c.soft : c.fill} stroke={c.border} strokeDasharray={p.style === 'dashed' ? '3 2' : undefined} />}
                <text x={w + 8} y={11}>{p.name}</text>
              </g>
            );
          })}
          {statusKey(layout, theme).map((s) => {
            const x = lx - PAD;
            lx += 32 + s.name.length * 6.4 + 18;
            return (
              <g key={s.name} transform={`translate(${x},0)`}>
                <rect x={0} y={1} width={22} height={11} rx={3} fill={s.fill} stroke={s.stroke} strokeWidth={s.dash ? 1.5 : 1} strokeDasharray={s.dash} />
                <text x={30} y={11}>{s.name}</text>
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}
