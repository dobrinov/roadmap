import { useState } from 'react';
import type { AgentResult } from './platform';

/** Comment → Claude edits the file. Shows progress and Claude's reply inline. */
export function CommentBox({ onSend, placeholder }: {
  onSend: (message: string, onProgress: (m: string) => void) => Promise<AgentResult>;
  placeholder: string;
}) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [thread, setThread] = useState<Array<{ who: 'you' | 'claude'; text: string; error?: boolean }>>([]);

  const send = async () => {
    const m = msg.trim();
    if (!m || busy) return;
    setThread((t) => [...t, { who: 'you', text: m }]);
    setMsg('');
    setBusy(true);
    setProgress('Reading the plan…');
    try {
      const res = await onSend(m, setProgress);
      setThread((t) => [...t, { who: 'claude', text: res.ok ? res.summary : res.error ?? 'Something went wrong', error: !res.ok }]);
    } catch (e) {
      setThread((t) => [...t, { who: 'claude', text: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <div className="comment-box">
      {thread.map((m, i) => (
        <div key={i} className={`msg ${m.who}${m.error ? ' error' : ''}`}>
          <span className="who">{m.who === 'you' ? 'You' : 'Claude'}</span>
          <p>{m.text}</p>
        </div>
      ))}
      {busy && <div className="msg claude busy"><span className="who">Claude</span><p className="shimmer">{progress}</p></div>}
      <div className="compose">
        <textarea
          rows={1} value={msg} placeholder={placeholder} disabled={busy} aria-label="Comment"
          onChange={(e) => setMsg(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
        />
        <button className="primary small" disabled={busy || !msg.trim()} onClick={send}>Send</button>
      </div>
    </div>
  );
}
