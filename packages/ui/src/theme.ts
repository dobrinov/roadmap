import type { Brand } from '@gantt/core';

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

/** Combines the app theme (light/dark) with a plan's branding. */
export function themeFor(brand: Brand | undefined, mode: 'light' | 'dark' | 'system' = 'system', prefersDark = false): Theme {
  const wantDark = brand?.theme ? brand.theme === 'dark' : mode === 'system' ? prefersDark : mode === 'dark';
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
