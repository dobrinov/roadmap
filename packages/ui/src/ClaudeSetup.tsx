import { useEffect, useRef, useState } from 'react';
import type { Platform, Settings } from './platform';
import { Icon } from './icons';

const INSTALL_URL = 'https://code.claude.com/docs/en/setup';

/** The small "Claude isn't connected" chip; the only trace of Claude in the app until it is set up. */
export function ClaudeChip({ onClick }: { onClick: () => void }) {
  return (
    <button className="claude-chip" onClick={onClick} data-tip="Set up Claude to draft and update plans for you">
      <span className="dot" /> Claude not connected
    </button>
  );
}

/** The agent in the top bar: green when it's connected and ready, grey until it's set up. */
export function AgentButton({ connected, onClick }: { connected: boolean; onClick: () => void }) {
  const tip = connected ? 'Agent active: ask it to plan, move or check work' : 'Agent not connected. Click to set it up';
  return (
    <button className="icon-btn bordered agent-btn" onClick={onClick} aria-label={tip} data-tip={tip}>
      <Icon name="agent" size={17} />
      <span className={`agent-dot${connected ? ' on' : ''}`} aria-hidden="true" />
    </button>
  );
}

/** What Claude does in the app, and the steps to connect it: Claude Code on this computer, signed in. */
export function ClaudeSetupBody({ platform, settings, onSettings }: { platform: Platform; settings: Settings; onSettings: (s: Settings) => void }) {
  const [checking, setChecking] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const state = settings.claude.state;

  const check = async () => {
    setChecking(true);
    try { onSettings(await platform.checkClaude()); } finally { setChecking(false); }
  };

  // After "Sign in" opens a terminal, keep checking until the sign-in lands (for up to 3 minutes).
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    poll.current = setInterval(async () => {
      const s = await platform.checkClaude();
      onSettings(s);
      if (s.claude.state === 'ready' || Date.now() - started > 180_000) setWaiting(false);
    }, 3000);
    return () => { if (poll.current) clearInterval(poll.current); };
  }, [waiting, platform, onSettings]);

  if (state === 'ready') {
    return (
      <div className="claude-setup">
        <div className="row gap"><span className="tag ok"><Icon name="check" size={11} /> Connected</span>
          <span className="muted small">Through Claude Code on this computer{settings.claude.email ? `, signed in as ${settings.claude.email}` : ''}.</span></div>
      </div>
    );
  }
  if (state === 'unavailable') {
    return <div className="claude-setup"><p className="muted">Claude works in the desktop app for now. The hosted version will add it here.</p></div>;
  }
  return (
    <div className="claude-setup">
      <p className="muted">With Claude, you describe a plan and it drafts it, you tell it what changed and it moves the dates, and it suggests ways out when something’s at risk. It runs through Claude Code on this computer, with your own Claude account.</p>
      <ol className="setup-steps">
        <li className={state === 'missing' ? 'now' : 'done'}>
          <b>{state === 'missing' ? 'Install Claude Code' : <><Icon name="check" size={12} /> Claude Code is installed</>}</b>
          {state === 'missing'
            ? <span>Follow the steps on the Claude Code page, then come back here. <button className="link" onClick={() => window.open(INSTALL_URL)}>Open the install page</button></span>
            : null}
        </li>
        <li className={state === 'signed-out' ? 'now' : ''}>
          <b>Sign in to Claude</b>
          {state === 'signed-out'
            ? <span>A terminal window opens; follow it to sign in with your Claude account in the browser. {waiting ? <span className="shimmer">Waiting for you to sign in…</span> : <button className="link" onClick={async () => { await platform.signInClaude(); setWaiting(true); }}>Sign in</button>}</span>
            : <span className="faint">After it’s installed.</span>}
        </li>
      </ol>
      <div className="row gap">
        <span className="grow" />
        <button className="small" onClick={() => void check()} disabled={checking}>{checking ? 'Checking…' : 'Check again'}</button>
      </div>
    </div>
  );
}

export function ClaudeSetupDialog({ platform, settings, onSettings, onClose }: { platform: Platform; settings: Settings; onSettings: (s: Settings) => void; onClose: () => void }) {
  const ready = settings.claude.state === 'ready';
  // Check once on open: they may have installed or signed in since the app started.
  useEffect(() => { void platform.checkClaude().then(onSettings); }, [platform, onSettings]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Set up Claude">
        <div className="modal-head">
          <h2><Icon name="sparkle" size={16} /> {ready ? 'Claude is connected' : 'Set up Claude'}</h2>
          <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
        </div>
        <ClaudeSetupBody platform={platform} settings={settings} onSettings={onSettings} />
        {ready && <div className="modal-foot"><button className="primary" onClick={onClose}>Done</button></div>}
      </div>
    </div>
  );
}
