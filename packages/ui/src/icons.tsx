import type { CSSProperties } from 'react';

const PATHS: Record<string, string> = {
  chevron: 'M5.5 3.5 10 8l-4.5 4.5',
  close: 'M4 4l8 8M12 4l-8 8',
  key: 'M2.5 4h11M4.5 8h7M6.5 12h3',
  history: 'M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.6h2.6M8 5v3.2l2 1.3',
  export: 'M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10',
  present: 'M2 3h12v8H2zM8 11v2.5M5 14h6',
  settings: 'M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 1.5v1.8M8 12.7v1.8M14.5 8h-1.8M3.3 8H1.5M12.6 3.4l-1.3 1.3M4.7 11.3l-1.3 1.3M12.6 12.6l-1.3-1.3M4.7 4.7 3.4 3.4',
  file: 'M4 1.5h5.5L12.5 4.5v10h-8.5zM9.5 1.5v3h3',
  code: 'M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5',
  plus: 'M8 3v10M3 8h10',
  sparkle: 'M8 1.5l1.6 4.9 4.9 1.6-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6z',
  left: 'M10 3.5 5.5 8l4.5 4.5',
  right: 'M6 3.5 10.5 8 6 12.5',
  up: 'M3.5 10 8 5.5l4.5 4.5',
  check: 'M3 8.5 6.5 12 13 4.5',
  open: 'M1.5 4.5v8.5h12.5l1.5-6H4L2.5 13M1.5 4.5V2.5h4.5l1.5 2h6v2.5',
  company: 'M2 14V5l4-2v11M6 14V7h8v7M2 14h12M8.5 9.5h1M11.5 9.5h1M8.5 11.5h1M11.5 11.5h1',
  image: 'M2 3h12v10H2zM2 11l3.5-3.5 3 3 2-2L14 12M10.5 6.5h.01',
};

export function Icon({ name, size = 16, style, strokeWidth = 1.5 }: { name: string; size?: number; style?: CSSProperties; strokeWidth?: number }) {
  if (name === 'lock') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style={style}>
        <rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" />
        <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style={style}>
      <path d={PATHS[name] ?? ''} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The Roadmap app mark: three timeline bars on a navy tile. */
export function AppMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#10141d" />
      <rect x="12" y="17" width="25" height="8.5" rx="4.25" fill="#4a6cff" />
      <rect x="22" y="27.75" width="23" height="8.5" rx="4.25" fill="#2a9ba3" />
      <rect x="31" y="38.5" width="21" height="8.5" rx="4.25" fill="#45c75b" />
    </svg>
  );
}
