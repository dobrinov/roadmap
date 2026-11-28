import type { Phase, PhaseStyle } from './types';

export interface ProcessTemplate {
  id: string;
  name: string;
  phases: Array<Omit<Phase, 'line'>>;
}

const p = (id: string, name: string, color: string, style: PhaseStyle, required: boolean, anywhere = false): Omit<Phase, 'line'> =>
  ({ id, name, color, style, required, anywhere });

// Colours carry meaning: blue is work (spike, build), green is release (beta, launch), indigo stripes are
// waits on others, and red, amber and orange are kept for problems (late, blocked, at risk).
const WAIT = p('wait', 'External wait', 'indigo', 'hatched', false, true);

export const PROCESS_TEMPLATES: ProcessTemplate[] = [
  {
    id: 'spike-build-beta-ga',
    name: 'Spike → Build → Beta → GA',
    phases: [p('spike', 'Spike', 'blue', 'dashed', false), p('build', 'Build', 'blue', 'solid', true), WAIT, p('beta', 'Beta', 'green', 'solid', false), p('ga', 'GA', 'green', 'milestone', true)],
  },
  {
    id: 'discovery-spike-ship',
    name: 'Discovery → Spike → Ship',
    phases: [p('discovery', 'Discovery', 'blue', 'dashed', false), p('spike', 'Spike', 'blue', 'dashed', true), WAIT, p('ship', 'Ship', 'green', 'milestone', true)],
  },
  {
    id: 'design-build-rollout',
    name: 'Design → Build → Rollout',
    phases: [p('design', 'Design', 'blue', 'solid', true), p('build', 'Build', 'blue', 'solid', true), WAIT, p('rollout', 'Rollout', 'green', 'solid', false), p('live', '100% live', 'green', 'milestone', true)],
  },
  {
    id: 'blank',
    name: 'Start from scratch',
    phases: [p('work', 'Work', 'blue', 'solid', true), WAIT, p('launch', 'Launch', 'green', 'milestone', true)],
  },
];

export const DEFAULT_PROCESS = PROCESS_TEMPLATES[0]!;

export const NAMED_COLORS: Record<string, { fill: string; border: string; text: string; soft: string }> = {
  violet: { fill: '#EDE9FE', border: '#8B5CF6', text: '#4C1D95', soft: '#F5F3FF' },
  blue: { fill: '#BFDBFE', border: '#60A5FA', text: '#1E3A8A', soft: '#DBEAFE' },
  red: { fill: '#FEF2F2', border: '#F87171', text: '#7F1D1D', soft: '#FEE2E2' },
  amber: { fill: '#FDE68A', border: '#F5C542', text: '#713F12', soft: '#FEF3C7' },
  green: { fill: '#86EFAC', border: '#22C55E', text: '#14532D', soft: '#DCFCE7' },
  teal: { fill: '#CCFBF1', border: '#14B8A6', text: '#134E4A', soft: '#F0FDFA' },
  pink: { fill: '#FCE7F3', border: '#EC4899', text: '#831843', soft: '#FDF2F8' },
  orange: { fill: '#FED7AA', border: '#FB923C', text: '#7C2D12', soft: '#FFEDD5' },
  indigo: { fill: '#C7D2FE', border: '#818CF8', text: '#312E81', soft: '#E0E7FF' },
  slate: { fill: '#E4E4E7', border: '#A1A1AA', text: '#27272A', soft: '#F4F4F5' },
};

/** Red, amber and orange mean a problem (late, blocked, at risk), so phases never use them. */
const RESERVED: Record<string, string> = { red: 'indigo', amber: 'teal', orange: 'pink' };

/** Colours a phase may use: everything except the ones kept for problems. */
export const COLOR_NAMES = Object.keys(NAMED_COLORS).filter((c) => !RESERVED[c]);

/**
 * The colour a phase is actually drawn in. Red, amber and orange (named, or a #hex in that range) are
 * kept for problems, so a phase asking for one is drawn in a calm colour instead.
 */
export function calmColor(color: string): string {
  if (RESERVED[color]) return RESERVED[color]!;
  if (/^#[0-9a-fA-F]{6}$/.test(color)) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    if (sat > 0.35 && max > 0.35) {
      const d = max - min;
      let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      hue = (hue * 60 + 360) % 360;
      if (hue < 50 || hue > 335) return 'indigo';
    }
  }
  return color;
}

/** Resolves a phase colour (named or #hex) to fill/border/text colours. */
export function phaseColors(requested: string): { fill: string; border: string; text: string; soft: string } {
  const color = calmColor(requested);
  const named = NAMED_COLORS[color];
  if (named) return named;
  if (/^#[0-9a-fA-F]{6}$/.test(color)) {
    const r = parseInt(color.slice(1, 3), 16), g = parseInt(color.slice(3, 5), 16), b = parseInt(color.slice(5, 7), 16);
    // A light tint of the colour, so custom colours sit as quietly as the named ones.
    const mix = (to: number, k: number) => `#${[r, g, b].map((c) => Math.round(c + (to - c) * k).toString(16).padStart(2, '0')).join('')}`;
    return { fill: mix(255, 0.65), border: mix(255, 0.2), text: mix(0, 0.6), soft: mix(255, 0.85) };
  }
  return NAMED_COLORS.slate!;
}
