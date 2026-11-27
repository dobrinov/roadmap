import type { Phase, PhaseStyle } from './types';

export interface ProcessTemplate {
  id: string;
  name: string;
  phases: Array<Omit<Phase, 'line'>>;
}

const p = (id: string, name: string, color: string, style: PhaseStyle, required: boolean, anywhere = false): Omit<Phase, 'line'> =>
  ({ id, name, color, style, required, anywhere });

const WAIT = p('wait', 'External wait', 'red', 'hatched', false, true);

export const PROCESS_TEMPLATES: ProcessTemplate[] = [
  {
    id: 'spike-build-beta-ga',
    name: 'Spike → Build → Beta → GA',
    phases: [p('spike', 'Spike', 'violet', 'dashed', false), p('build', 'Build', 'blue', 'solid', true), WAIT, p('beta', 'Beta', 'amber', 'solid', false), p('ga', 'GA', 'green', 'milestone', true)],
  },
  {
    id: 'discovery-spike-ship',
    name: 'Discovery → Spike → Ship',
    phases: [p('discovery', 'Discovery', 'teal', 'dashed', false), p('spike', 'Spike', 'violet', 'dashed', true), WAIT, p('ship', 'Ship', 'green', 'milestone', true)],
  },
  {
    id: 'design-build-rollout',
    name: 'Design → Build → Rollout',
    phases: [p('design', 'Design', 'pink', 'solid', true), p('build', 'Build', 'blue', 'solid', true), WAIT, p('rollout', 'Rollout', 'amber', 'solid', false), p('live', '100% live', 'green', 'milestone', true)],
  },
  {
    id: 'blank',
    name: 'Start from scratch',
    phases: [p('work', 'Work', 'blue', 'solid', true), WAIT, p('launch', 'Launch', 'green', 'milestone', true)],
  },
];

export const DEFAULT_PROCESS = PROCESS_TEMPLATES[0]!;

export const NAMED_COLORS: Record<string, { fill: string; border: string; text: string; soft: string }> = {
  violet: { fill: '#EDE9FE', border: '#8B5CF6', text: '#5B21B6', soft: '#F5F3FF' },
  blue: { fill: '#3B82F6', border: '#3B82F6', text: '#FFFFFF', soft: '#DBEAFE' },
  red: { fill: '#FEF2F2', border: '#F87171', text: '#7F1D1D', soft: '#FEE2E2' },
  amber: { fill: '#FBBF24', border: '#FBBF24', text: '#422006', soft: '#FEF3C7' },
  green: { fill: '#16A34A', border: '#16A34A', text: '#FFFFFF', soft: '#DCFCE7' },
  teal: { fill: '#CCFBF1', border: '#14B8A6', text: '#134E4A', soft: '#F0FDFA' },
  pink: { fill: '#FCE7F3', border: '#EC4899', text: '#831843', soft: '#FDF2F8' },
  orange: { fill: '#FB923C', border: '#FB923C', text: '#431407', soft: '#FFEDD5' },
  indigo: { fill: '#6366F1', border: '#6366F1', text: '#FFFFFF', soft: '#E0E7FF' },
  slate: { fill: '#E4E4E7', border: '#A1A1AA', text: '#27272A', soft: '#F4F4F5' },
};

export const COLOR_NAMES = Object.keys(NAMED_COLORS);

/** Resolves a phase colour (named or #hex) to fill/border/text colours. */
export function phaseColors(color: string): { fill: string; border: string; text: string; soft: string } {
  const named = NAMED_COLORS[color];
  if (named) return named;
  if (/^#[0-9a-fA-F]{6}$/.test(color)) {
    const r = parseInt(color.slice(1, 3), 16), g = parseInt(color.slice(3, 5), 16), b = parseInt(color.slice(5, 7), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return { fill: color, border: color, text: lum > 0.6 ? '#18181B' : '#FFFFFF', soft: `${color}22` };
  }
  return NAMED_COLORS.slate!;
}
