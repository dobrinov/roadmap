import { type Brand, phaseColors } from '@gantt/core';

export interface Theme {
  dark: boolean;
  bg: string;
  surface: string;
  raised: string;
  text: string;
  muted: string;
  faint: string;
  line: string;
  grid: string;
  hover: string;
  accent: string;
  accentText: string;
  risk: string;
  riskSoft: string;
  watch: string;
  watchSoft: string;
  ok: string;
  okSoft: string;
  font: string;
  mono: string;
}

const FONT = `Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
const MONO = `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;

export const lightTheme: Theme = {
  dark: false, bg: '#FFFFFF', surface: '#FFFFFF', raised: '#FAFAF9', text: '#18181B', muted: '#52525B', faint: '#A1A1AA',
  line: '#ECECEC', grid: '#F4F4F5', hover: '#F4F4F5', accent: '#18181B', accentText: '#FFFFFF',
  risk: '#DC2626', riskSoft: '#FEF2F2', watch: '#D97706', watchSoft: '#FFFBEB', ok: '#16A34A', okSoft: '#F0FDF4',
  font: FONT, mono: MONO,
};

export const darkTheme: Theme = {
  dark: true, bg: '#111113', surface: '#18181B', raised: '#1F1F23', text: '#F4F4F5', muted: '#A1A1AA', faint: '#71717A',
  line: '#2A2A2E', grid: '#222226', hover: '#26262B', accent: '#F4F4F5', accentText: '#18181B',
  risk: '#F87171', riskSoft: '#3A1D1D', watch: '#FBBF24', watchSoft: '#3A2E12', ok: '#4ADE80', okSoft: '#16301F',
  font: FONT, mono: MONO,
};

function readableOn(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#FFFFFF';
  const n = parseInt(m[1]!, 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#18181B' : '#FFFFFF';
}

/**
 * Combines the app's light or dark setting with a plan's branding (accent, font).
 * Light or dark is the app's choice alone: a plan's old `brand theme` line is ignored.
 */
export function themeFor(brand: Brand | undefined, mode: 'light' | 'dark' | 'system' = 'system', prefersDark = false): Theme {
  const wantDark = mode === 'system' ? prefersDark : mode === 'dark';
  const base = wantDark ? darkTheme : lightTheme;
  const t: Theme = { ...base };
  if (brand?.accent && /^#[0-9a-f]{6}$/i.test(brand.accent)) {
    t.accent = brand.accent;
    t.accentText = readableOn(brand.accent);
  }
  if (brand?.font) t.font = `"${brand.font}", ${FONT}`;
  return t;
}

/** Writes a theme to CSS custom properties. */
export function applyTheme(t: Theme, el: HTMLElement = document.documentElement) {
  const vars: Record<string, string> = {
    '--bg': t.bg, '--surface': t.surface, '--raised': t.raised, '--text': t.text, '--muted': t.muted, '--faint': t.faint,
    '--line': t.line, '--grid': t.grid, '--hover': t.hover, '--accent': t.accent, '--accent-text': t.accentText,
    '--risk': t.risk, '--risk-soft': t.riskSoft, '--watch': t.watch, '--watch-soft': t.watchSoft, '--ok': t.ok, '--ok-soft': t.okSoft,
    '--font': t.font, '--mono': t.mono,
  };
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  el.dataset.theme = t.dark ? 'dark' : 'light';
}

export function toneColor(t: Theme, tone: 'risk' | 'watch' | 'ok' | 'done' | 'maybe'): string {
  return tone === 'risk' ? t.risk : tone === 'watch' ? t.watch : tone === 'ok' ? t.ok : t.faint;
}

export type PhaseColors = { fill: string; border: string; text: string; soft: string };

const hex = (c: string) => /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : null;
function mix(a: string, b: string, k: number): string {
  const x = hex(a), y = hex(b);
  if (!x || !y) return a;
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

const darkCache = new Map<string, PhaseColors>();
/**
 * Phase colours are written for a light page: a pale fill, a strong border and dark text.
 * On a dark page the same hue becomes a deep tinted fill with light text, so bars glow less and stay readable.
 */
export function themedColors(c: PhaseColors, t: Theme): PhaseColors {
  if (!t.dark) return c;
  const key = `${c.fill}|${c.border}|${c.text}|${c.soft}|${t.bg}`;
  let out = darkCache.get(key);
  if (!out) {
    out = { fill: mix(t.bg, c.border, 0.34), border: mix(c.border, '#ffffff', 0.12), text: mix(c.fill, '#ffffff', 0.35), soft: mix(t.bg, c.border, 0.16) };
    darkCache.set(key, out);
  }
  return out;
}

/** A phase's colours for the app as it is shown right now (light or dark), for swatches outside the chart. */
export function uiPhaseColors(color: string): PhaseColors {
  const c = phaseColors(color);
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? themedColors(c, darkTheme) : c;
}
