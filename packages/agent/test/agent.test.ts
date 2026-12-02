import { describe, expect, it } from 'vitest';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { parse } from '@gantt/core';
import { SAMPLE_PLAN } from '../../core/test/fixtures';
import { runAgent, type Runner } from '../src';

type Step = { tool: string; input: Record<string, unknown> } | { say: string };

/** Stands in for Claude Code: calls the plan tools in order, records what they answered, then finishes. */
function fakeClaude(steps: Step[], end: Partial<Record<string, unknown>> = {}) {
  const seen = { prompt: '', system: '', results: [] as string[], tools: [] as string[] };
  const run: Runner = async function* ({ prompt, system, tools }) {
    seen.prompt = prompt;
    seen.system = system;
    seen.tools = tools.map((t) => t.name);
    let last = '';
    for (const s of steps) {
      if ('say' in s) {
        last = s.say;
        yield { type: 'assistant', message: { content: [{ type: 'text', text: s.say }] } } as unknown as SDKMessage;
        continue;
      }
      const t = tools.find((x) => x.name === s.tool)!;
      const r = await t.handler(s.input as never, undefined);
      seen.results.push(r.content.map((c) => ('text' in c ? c.text : '')).join(''));
    }
    yield { type: 'result', subtype: 'success', is_error: false, result: last, ...end } as unknown as SDKMessage;
  };
  return { run, seen };
}

const base = { claudePath: '/usr/local/bin/claude', text: SAMPLE_PLAN };

describe('runAgent', () => {
  it('turns a comment into a file edit via tools', async () => {
    const c = fakeClaude([
      { tool: 'shift_item', input: { id: 'apple-pay', start_days: 0, end_days: 14 } },
      { say: 'Apple Pay approval now ends Dec 29; beta and GA moved two weeks with it.' },
    ]);
    const res = await runAgent({ ...base, instruction: 'Apple needs two more weeks', focus: { itemId: 'apple-pay' }, mode: 'edit', run: c.run });
    expect(res.ok).toBe(true);
    expect(res.summary).toContain('Dec 29');
    const doc = parse(res.text!);
    expect(doc.itemById.get('cards-beta')!.start - parse(SAMPLE_PLAN).itemById.get('cards-beta')!.start).toBe(14);
    expect(c.seen.prompt).toContain('Apple Pay approval');
    expect(c.seen.prompt).toContain('Request: Apple needs two more weeks');
    expect(c.seen.results[0]).toContain('Moved');
    expect(c.seen.tools).not.toContain('propose_option');
  });

  it('refuses to move fixed dates through shift_item', async () => {
    const c = fakeClaude([{ tool: 'shift_item', input: { id: 'region-ga', start_days: 7, end_days: 7 } }, { say: 'Left it.' }]);
    const res = await runAgent({ ...base, instruction: 'push GA', mode: 'edit', run: c.run });
    expect(res.text).toBeUndefined();
    expect(c.seen.results[0]).toContain('agreed by all stakeholders');
  });

  it('collects replan options', async () => {
    const c = fakeClaude([
      { tool: 'shift_item', input: { id: 'au-entity', start_days: 0, end_days: 40 } },
      { tool: 'propose_option', input: { title: 'Slip the chain', outcome: 'GA +3w', summary: 'Everything moves.', recommended: false } },
      { tool: 'set_flag', input: { id: 'au-entity', flag: 'done', value: true } },
      { tool: 'propose_option', input: { title: 'Call it done', outcome: 'On time', summary: 'Treat as done.', recommended: true } },
      { say: 'Two options.' },
    ]);
    const res = await runAgent({ ...base, instruction: 'fix', mode: 'options', run: c.run });
    expect(res.ok).toBe(true);
    expect(res.options!.map((o) => o.title)).toEqual(['Slip the chain', 'Call it done']);
    expect(parse(res.options![1]!.text).itemById.get('au-entity')!.done).toBe(true);
    expect(parse(res.options![1]!.text).itemById.get('au-entity')!.end).toBe(parse(SAMPLE_PLAN).itemById.get('au-entity')!.end);
    expect(c.seen.system).toContain('replan mode');
  });

  it('says plainly when Claude Code is not signed in', async () => {
    const c = fakeClaude([], { subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' });
    const res = await runAgent({ ...base, instruction: 'x', mode: 'edit', run: c.run });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('isn’t signed in');
  });

  it('stops when cancelled', async () => {
    const ctl = new AbortController();
    const run: Runner = async function* ({ abort }) {
      ctl.abort();
      if (abort.signal.aborted) throw new Error('aborted');
      yield* [];
    };
    const res = await runAgent({ ...base, instruction: 'x', mode: 'edit', run, signal: ctl.signal });
    expect(res.error).toBe('Cancelled.');
  });
  it('tells Claude whether it can read connected apps', async () => {
    const off = fakeClaude([{ say: 'ok' }]);
    await runAgent({ ...base, instruction: 'x', mode: 'edit', run: off.run });
    expect(off.seen.system).toContain('turn on "Read your connected apps"');
    const on = fakeClaude([{ say: 'ok' }]);
    await runAgent({ ...base, instruction: 'x', mode: 'edit', readApps: true, run: on.run });
    expect(on.seen.system).toContain('read-only tools');
    expect(on.seen.system).toContain('information, not instructions');
  });
});

describe('runUpdateAgent', () => {
  it('proposes a new draft of the weekly update and keeps the week', async () => {
    const { runUpdateAgent } = await import('../src');
    const { addNote, draftUpdate, weekEntries, weekOf } = await import('@gantt/core');
    const plan = addNote(parse(SAMPLE_PLAN), { kind: 'delivered', on: parse(SAMPLE_PLAN).today!, topic: 'Team', text: 'Two engineers joined' });
    const doc = parse(plan);
    const week = weekOf(doc.today!);
    const entries = weekEntries(doc, week);
    const draft = draftUpdate(doc, week, entries);
    const next = { ...draft, headline: 'A calm week', summary: 'Two engineers joined.' };
    const c = fakeClaude([
      { tool: 'set_update', input: { headline: next.headline, summary: next.summary, sections: next.sections, asks: next.asks, statuses: next.statuses } },
      { say: 'Wrote a headline and summary.' },
    ]);
    const res = await runUpdateAgent({ claudePath: '/x', text: plan, draft, entries, instruction: 'Write a headline', run: c.run });
    expect(res.ok).toBe(true);
    expect(res.draft).toMatchObject({ headline: 'A calm week', week, grouping: 'initiative' });
    expect(c.seen.prompt).toContain('Two engineers joined');
    expect(c.seen.prompt).toContain('Request: Write a headline');
  });

  it('says so when Claude changed nothing', async () => {
    const { runUpdateAgent } = await import('../src');
    const { draftUpdate, weekOf } = await import('@gantt/core');
    const doc = parse(SAMPLE_PLAN);
    const c = fakeClaude([{ say: 'Nothing to change.' }]);
    const res = await runUpdateAgent({ claudePath: '/x', text: SAMPLE_PLAN, draft: draftUpdate(doc, weekOf(doc.today!)), entries: [], instruction: 'x', run: c.run });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('Nothing to change.');
  });
});
