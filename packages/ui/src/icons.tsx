import type { CSSProperties } from 'react';

const PATHS: Record<string, string> = {
  chevron: 'M5.5 3.5 10 8l-4.5 4.5',
  lanes: 'M2 4h6.5M5 8h9M3.5 12h5.5',
  diamond: 'M8 2.5 13.5 8 8 13.5 2.5 8z',
  blocked: 'M8 2.5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11zM4.2 11.8l7.6-7.6',
  comment: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  expandAll: 'M4.5 3 8 6.5 11.5 3M4.5 9.5 8 13l3.5-3.5',
  collapseAll: 'M4.5 6.5 8 3l3.5 3.5M4.5 13 8 9.5l3.5 3.5',
  close: 'M4 4l8 8M12 4l-8 8',
  key: 'M2.5 4h11M4.5 8h7M6.5 12h3',
  history: 'M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.6h2.6M8 5v3.2l2 1.3',
  export: 'M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10',
  present: 'M2 3h12v8H2zM8 11v2.5M5 14h6',
  settings: 'M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 1.5v1.8M8 12.7v1.8M14.5 8h-1.8M3.3 8H1.5M12.6 3.4l-1.3 1.3M4.7 11.3l-1.3 1.3M12.6 12.6l-1.3-1.3M4.7 4.7 3.4 3.4',
  file: 'M4 1.5h5.5L12.5 4.5v10h-8.5zM9.5 1.5v3h3',
  code: 'M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  sparkle: 'M8 1.5l1.6 4.9 4.9 1.6-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6z',
  left: 'M10 3.5 5.5 8l4.5 4.5',
  right: 'M6 3.5 10.5 8 6 12.5',
  up: 'M3.5 10 8 5.5l4.5 4.5',
  check: 'M3 8.5 6.5 12 13 4.5',
  search: 'M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M10.3 10.3 13.5 13.5',
  open: 'M1.5 4.5v8.5h12.5l1.5-6H4L2.5 13M1.5 4.5V2.5h4.5l1.5 2h6v2.5',
  company: 'M2 14V5l4-2v11M6 14V7h8v7M2 14h12M8.5 9.5h1M11.5 9.5h1M8.5 11.5h1M11.5 11.5h1',
  image: 'M2 3h12v10H2zM2 11l3.5-3.5 3 3 2-2L14 12M10.5 6.5h.01',
  home: 'M2.5 7.5 8 3l5.5 4.5M4 6.5V13h8V6.5',
  layers: 'M8 2.5 14 5.5 8 8.5 2 5.5zM2 8.5l6 3 6-3M2 11.2l6 3 6-3',
  sliders: 'M2.5 4.5h6.5M12 4.5h1.5M2.5 8h2M7.5 8h6M2.5 11.5h8M13.5 11.5h0M10.5 3v3M6 6.5v3M12 10v3',
  share: 'M8 2v8.5M5 5l3-3 3 3M3.5 8.5V13.5h9V8.5',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  eyeOff: 'M2 2l12 12M6.5 3.7A6.6 6.6 0 0 1 8 3.5c4 0 6.5 4.5 6.5 4.5a11 11 0 0 1-2 2.6M4.3 5.3A11 11 0 0 0 1.5 8S4 12.5 8 12.5a6 6 0 0 0 3-.8',
  grip: 'M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5',
  send: 'M8 13V3M3.5 7.5 8 3l4.5 4.5',
  star: 'M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3 4.3 13.3l.8-4.1L2 6.3l4.2-.5z',
  play: 'M5 3v10l8-5z',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  log: 'M3.5 2.5h9v11h-9zM6 5.5h4M6 8h4M6 10.5h2.5',
  users: 'M6 7.5a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM1.8 13.5c.4-2.4 2.1-3.8 4.2-3.8s3.8 1.4 4.2 3.8M10.5 3.2a2.2 2.2 0 0 1 0 4.2M11.8 9.9c1.3.5 2.2 1.7 2.4 3.6',
  calendar: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3',
  arrowUp: 'M8 13V3M4 7l4-4 4 4',
  arrowDown: 'M8 3v10M4 9l4 4 4-4',
  pencil: 'M10.5 2.5l3 3L6 13H3v-3z',
  alert: 'M8 2 14.5 13.5h-13zM8 6.5v3M8 11.5h.01',
  info: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM8 7.5v3.5M8 5h.01',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  agent: 'M3.5 6h9a1.5 1.5 0 0 1 1.5 1.5v4.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12V7.5A1.5 1.5 0 0 1 3.5 6zM8 6V3.5M8 2.5h.01M6 9.2v1.2M10 9.2v1.2M.5 9v2M15.5 9v2',
  link: 'M6.8 9.2a2.9 2.9 0 0 0 4.1 0l2.2-2.2a2.9 2.9 0 0 0-4.1-4.1l-.9.9M9.2 6.8a2.9 2.9 0 0 0-4.1 0L2.9 9a2.9 2.9 0 0 0 4.1 4.1l.9-.9',
  unlink: 'M9.6 4.6l.8-.8a2.6 2.6 0 0 1 3.7 3.7l-.8.8M6.4 11.4l-.8.8a2.6 2.6 0 0 1-3.7-3.7l.8-.8M2 2l12 12',
  target: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 .5v2M8 13.5v2M.5 8h2M13.5 8h2',
};

export function Icon({ name, size = 16, style, strokeWidth = 1.5 }: { name: string; size?: number; style?: CSSProperties; strokeWidth?: number }) {
  if (name === 'trash') {
    // Heroicons' outline trash can (MIT licence).
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={style}
        fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        <path d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
      </svg>
    );
  }
  if (name === 'handshake') {
    // Two hands clasped: agreed by all stakeholders.
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={style}
        fill="none" stroke="currentColor" strokeWidth={strokeWidth * 1.4} strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 7.5h3l2.5 1.5" />
        <path d="M22 7.5h-3l-4.2-1.8a2 2 0 0 0-1.7.1L8.6 8.7a1.5 1.5 0 0 0 1.6 2.5l2.6-1.4 5.7 5.2" />
        <path d="M2 15h3l4.4 4a1.4 1.4 0 0 0 2-2" />
        <path d="M22 15h-3.5" />
        <path d="M11.4 17l1.6 1.4a1.4 1.4 0 0 0 2-2" />
        <path d="M15 16.4l.5.4a1.4 1.4 0 0 0 2-2l-.5-.5" />
        <path d="M5 7.5v7.5M19 7.5v7.5" />
      </svg>
    );
  }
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
