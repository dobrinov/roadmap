import { useState } from 'react';
import type { Doc, Item } from '@gantt/core';
import { addQuestion, itemTitle, removeQuestion, setQuestion } from '@gantt/core';
import { Icon } from './icons';

/**
 * What isn't clear yet about a phase or launch, on its card. Open questions come first; answering one resolves it,
 * and the answer stays with it. Without `commit` the list is read-only (and hidden when there's nothing to show).
 */
export function Questions({ doc, it, commit }: {
  doc: Doc; it: Item;
  /** The plan's new text, what changed, and the item's id afterwards (adding a question can give it one). */
  commit?: (text: string, message: string, id: string) => void;
}) {
  /** Which form is open: a new question, or the answer to question `n`. */
  const [form, setForm] = useState<null | 'ask' | number>(null);
  const [draft, setDraft] = useState('');
  const name = itemTitle(doc, it);
  const qs = it.questions.map((q, i) => ({ ...q, i }));
  const open = qs.filter((q) => !q.answer);
  const answered = qs.filter((q) => q.answer);
  if (!qs.length && !commit) return null;

  const close = () => { setForm(null); setDraft(''); };
  const start = (f: 'ask' | number) => { setForm(f); setDraft(''); };
  const submit = () => {
    const t = draft.trim();
    if (!t || !commit) return;
    if (form === 'ask') {
      const r = addQuestion(doc, it.id, t);
      commit(r.text, `Question on ${name}: ${t}`, r.id);
    } else if (typeof form === 'number') {
      commit(setQuestion(doc, it.id, form, { answer: t }), `Answered on ${name}: ${it.questions[form]!.text}`, it.id);
    }
    close();
  };

  const field = (placeholder: string, label: string, action: string) => (
    <form className="pc-q-form" onSubmit={(e) => { e.preventDefault(); submit(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={label} placeholder={placeholder} />
      <button type="submit" className="primary small" disabled={!draft.trim()}>{action}</button>
    </form>
  );

  return (
    <div className="pc-questions">
      {qs.length > 0 && (
        <div className="pc-deps-head">
          Questions{open.length > 0 && answered.length > 0 ? ` · ${open.length} open` : ''}
        </div>
      )}
      {[...open, ...answered].map((q) => (
        <div key={q.line} className={`pc-q${q.answer ? ' answered' : ''}`}>
          <div className="pc-q-row">
            <span className="pc-q-mark" aria-hidden>{q.answer ? <Icon name="check" size={12} strokeWidth={2} /> : '?'}</span>
            <span className="pc-q-text">{q.text}</span>
            {commit && (
              <span className="pc-q-tools">
                {q.answer
                  ? <button className="link small" onClick={() => commit(setQuestion(doc, it.id, q.i, { answer: null }), `Reopened a question on ${name}: ${q.text}`, it.id)}>Reopen</button>
                  : form !== q.i && <button className="link small" onClick={() => start(q.i)}>Answer</button>}
                <button className="icon-btn small pc-dep-x" aria-label={`Remove the question "${q.text}"`} title="Remove this question"
                  onClick={() => commit(removeQuestion(doc, it.id, q.i), `Removed a question on ${name}: ${q.text}`, it.id)}>
                  <Icon name="close" size={14} strokeWidth={2} />
                </button>
              </span>
            )}
          </div>
          {q.answer && <p className="pc-q-answer">{q.answer}</p>}
          {form === q.i && field('What did you find out?', `Answer to: ${q.text}`, 'Resolve')}
        </div>
      ))}
      {commit && (form === 'ask'
        ? field(`What isn't clear about ${name}?`, `A question about ${name}`, 'Add')
        : <button className="link small pc-q-add" onClick={() => start('ask')}><Icon name="plus" size={12} /> Add a question</button>)}
    </div>
  );
}
