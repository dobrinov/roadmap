import { describe, expect, it } from 'vitest';
import { parse } from '@gantt/core';
import { SAMPLE_PLAN } from '../../core/test/fixtures';
import { runAgent } from '../src';

/** A fake Messages API that replays scripted assistant turns and records requests. */
function fakeApi(turns: Array<Array<Record<string, unknown>>>) {
  const requests: any[] = [];
  let n = 0;
  const f = (async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    const content = turns[n++] ?? [{ type: 'text', text: 'done' }];
    const toolUse = content.some((c) => c.type === 'tool_use');
    const body = {
      id: `msg_${n}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content,
      stop_reason: toolUse ? 'tool_use' : 'end_turn', stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { fetch: f, requests };
}

describe('runAgent', () => {
  it('turns a comment into a file edit via tools', async () => {
    const api = fakeApi([
      [{ type: 'tool_use', id: 'tu_1', name: 'shift_item', input: { id: 'apple-pay', start_days: 0, end_days: 14 } }],
      [{ type: 'text', text: 'Apple Pay approval now ends Dec 29; beta and GA moved two weeks with it.' }],
    ]);
    const res = await runAgent({ apiKey: 'test', text: SAMPLE_PLAN, instruction: 'Apple needs two more weeks', focus: { itemId: 'apple-pay' }, mode: 'edit', fetch: api.fetch });
    expect(res.ok).toBe(true);
    expect(res.summary).toContain('Dec 29');
    const doc = parse(res.text!);
    expect(doc.itemById.get('cards-beta')!.start - parse(SAMPLE_PLAN).itemById.get('cards-beta')!.start).toBe(14);
    // Request shape
    const first = api.requests[0];
    expect(first.model).toBe('claude-opus-5-5');
    expect(first.fallbacks).toBe('default');
    expect(first.messages[0].content).toContain('Apple Pay approval');
    // The tool result went back to the model
    const second = api.requests[1];
    const result = second.messages.at(-1).content[0];
    expect(result.type).toBe('tool_result');
    expect(JSON.stringify(result.content)).toContain('Moved');
  });

  it('refuses to move fixed dates through shift_item', async () => {
    const api = fakeApi([
      [{ type: 'tool_use', id: 'tu_1', name: 'shift_item', input: { id: 'region-ga', start_days: 7, end_days: 7 } }],
      [{ type: 'text', text: 'Left it.' }],
    ]);
    const res = await runAgent({ apiKey: 'test', text: SAMPLE_PLAN, instruction: 'push GA', mode: 'edit', fetch: api.fetch });
    expect(res.text).toBeUndefined();
    expect(JSON.stringify(api.requests[1].messages.at(-1).content[0].content)).toContain('agreed by all stakeholders');
  });

  it('collects replan options', async () => {
    const api = fakeApi([
      [{ type: 'tool_use', id: 'a', name: 'shift_item', input: { id: 'au-entity', start_days: 0, end_days: 40 } }],
      [{ type: 'tool_use', id: 'b', name: 'propose_option', input: { title: 'Slip the chain', outcome: 'GA +3w', summary: 'Everything moves.', recommended: false } }],
      [{ type: 'tool_use', id: 'c', name: 'set_flag', input: { id: 'au-entity', flag: 'done', value: true } }],
      [{ type: 'tool_use', id: 'd', name: 'propose_option', input: { title: 'Call it done', outcome: 'On time', summary: 'Treat as done.', recommended: true } }],
      [{ type: 'text', text: 'Two options.' }],
    ]);
    const res = await runAgent({ apiKey: 'test', text: SAMPLE_PLAN, instruction: 'fix', mode: 'options', fetch: api.fetch });
    expect(res.ok).toBe(true);
    expect(res.options!.map((o) => o.title)).toEqual(['Slip the chain', 'Call it done']);
    expect(parse(res.options![1]!.text).itemById.get('au-entity')!.done).toBe(true);
    expect(parse(res.options![1]!.text).itemById.get('au-entity')!.end).toBe(parse(SAMPLE_PLAN).itemById.get('au-entity')!.end);
  });

  it('reports a bad key in plain words', async () => {
    const f = (async () => new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    const res = await runAgent({ apiKey: 'bad', text: SAMPLE_PLAN, instruction: 'x', mode: 'edit', fetch: f });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('API key');
  });
});
