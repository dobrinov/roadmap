import Anthropic from '@anthropic-ai/sdk';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import {
  computeIssues, countable, docToday, editLines, formatIso, formatLong, itemTitle, numbered, parse,
  openBefore, setDone, setFixed, shiftItem,
} from '@gantt/core';

export const MODEL = 'claude-opus-5-5';

export interface AgentInput {
  apiKey: string;
  text: string;
  instruction: string;
  focus?: { itemId?: string; initiativeId?: string; issueId?: string };
  mode: 'edit' | 'options';
  onProgress?: (message: string) => void;
  signal?: AbortSignal;
  /** For tests: a fetch implementation to use instead of the network. */
  fetch?: typeof fetch;
}

export interface AgentOutput {
  ok: boolean;
  summary: string;
  text?: string;
  options?: Array<{ title: string; outcome: string; summary: string; text: string; recommended?: boolean }>;
  error?: string;
}

const SYSTEM = `You maintain a project plan stored as a plain-text .plan file. People comment on the chart (or ask for a replan) and you change the file for them.

The .plan format, one line per piece of work:
- \`plan "Title"\`, \`range Aug 2026 .. Mar 2027\`, \`today 2026-11-27\`, \`year starts Apr\` (financial year; sets the quarters), \`brand …\`, \`rule buffer 2w before ga\`, \`process "…"\`, \`phase <id> "<Name>" <colour> <solid|dashed|hatched|milestone> <required|optional> [anywhere]\` are header lines.
- \`# Title\` starts a vision (a long-term goal). \`## Title\` starts an initiative under it. \`## Title maybe Jan .. Mar\` is an undecided initiative with an optional rough window. \`## Title  Jan .. Mar 2027\` gives an initiative a planned timeframe, with or without phases. \`## Title  lanes one|auto|split\` sets how that initiative's phases are laid out (a \`lanes …\` header line sets the plan's default). \`## Title  blocked "reason"\` flags an initiative as blocked; everything that waits on it is held up too. Remove the flag when the person says it is unblocked.
- Item lines: \`<phase> <dates> [id] ["label"] [by <who>] [after <id> <id>…] [done] [fixed] [accepted "reason"]\`. \`accepted "reason"\` greys out that item's buffer or dependency warning; add it only when the person says they accept the warning. \`## Title  no ga\` says an initiative never has that required phase.
- \`moved <id> <from> to <to> on <day>\` lines are the log of date changes. Don't write or edit them: when you change dates, the app asks the person whether to log them.
  Dates: \`Nov 9\` (single day / milestone), \`Nov 9 .. Dec 7\` (inclusive range), \`Nov 9 +4w\` (duration in d/w/m), \`~\` before the end date = soft end, \`?\` after a date = tentative. Years are inferred from the range; write \`Jan 12 2028\` only when needed.
  \`after\` lists the ids this item waits on. \`by\` names who an external wait depends on. \`done\` = finished. \`fixed\` = a date agreed by all stakeholders.
- \`//\` starts a comment.

How to work:
- Make the smallest change that does what was asked. Keep ids, labels, comments and column alignment as they are.
- Prefer the tools: shift_item moves an item and everything that waits on it; set_flag marks items done or fixed; edit_lines is for anything else (adding/removing/rewording lines, new initiatives). Line numbers are 1-based and refer to the file as it is now; call check_plan if you are unsure of the current text.
- Something can only be marked done once everything before it (what it waits on, and the earlier phases of its initiative) is done. If the person says it is done, mark the earlier work done too only when they said that work is finished as well; otherwise say what is still open.
- Fixed dates are agreed by all stakeholders. Never move a fixed item, or remove its \`fixed\` flag, unless the person explicitly asks for that date to change. If a slip would push into a fixed date, leave the fixed date where it is and say clearly that it is now at risk.
- Flexible dates (no \`fixed\`) are goals and can move.
- If the request is ambiguous, pick the most reasonable reading, do it, and say what you assumed. Ask nothing back.
- When you are done, reply in one or two short, plain sentences for the person who commented: what changed (with dates), and anything now at risk. No markdown, no lists, no line numbers or ids.`;

const OPTIONS_ADDENDUM = `

You are in replan mode. Produce two or three genuinely different ways to resolve the problem (for example: slip what depends on it, protect a date by cutting or splitting scope, re-sequence work). For each option:
1. Edit the plan with the tools, starting from the original file.
2. Call propose_option with a short title (2–5 words), the outcome in a few words (e.g. "GA +3w" or "NZ on time · AU +3w"), a one-sentence summary, and whether you recommend it.
The working copy resets to the original after each propose_option. Recommend exactly one option. After the last option, reply with one sentence.`;

function context(text: string, focus: AgentInput['focus']): string {
  const doc = parse(text);
  const issues = countable(computeIssues(doc));
  const parts = [
    `Today is ${formatLong(docToday(doc))} (${formatIso(docToday(doc))}).`,
    `The plan file, with line numbers:\n${numbered(text)}`,
    issues.length ? `Current problems the app detected:\n${issues.map((i) => `- ${i.title}. ${i.detail}`).join('\n')}` : 'The app detected no problems.',
  ];
  const it = focus?.itemId ? doc.itemById.get(focus.itemId) : undefined;
  if (it) {
    parts.push(`The comment was left on "${itemTitle(doc, it)}" (line ${it.line + 1}${it.explicitId ? `, id ${it.id}` : ''}).`);
  }
  const ini = focus?.initiativeId ? doc.initiatives.find((i) => i.id === focus.initiativeId) : undefined;
  if (ini) parts.push(`The comment was left on the initiative "${ini.title}" (line ${ini.line + 1}).`);
  return parts.join('\n\n');
}

function describeIssues(text: string): string {
  const doc = parse(text);
  const issues = countable(computeIssues(doc));
  const diags = doc.diagnostics.map((d) => `Line ${d.line + 1}: ${d.message}`);
  return [
    diags.length ? `The file has syntax problems:\n${diags.join('\n')}` : 'The file parses cleanly.',
    issues.filter((i) => i.kind !== 'diagnostic').length
      ? `Plan problems now:\n${issues.filter((i) => i.kind !== 'diagnostic').map((i) => `- ${i.title}`).join('\n')}`
      : 'No plan problems.',
  ].join('\n');
}

export async function runAgent(input: AgentInput): Promise<AgentOutput> {
  const client = new Anthropic({ apiKey: input.apiKey, ...(input.fetch ? { fetch: input.fetch, maxRetries: 0 } : {}) });
  const original = input.text;
  let working = original;
  const options: NonNullable<AgentOutput['options']> = [];
  const progress = (m: string) => input.onProgress?.(m);
  const docNow = () => parse(working);
  const nameOf = (id: string) => {
    const d = docNow();
    const it = d.itemById.get(id);
    return it ? itemTitle(d, it) : id;
  };

  const tools = [
    betaZodTool({
      name: 'check_plan',
      description: 'Returns the current working copy of the plan with line numbers, plus any syntax or plan problems.',
      inputSchema: z.object({}),
      run: () => `${numbered(working)}\n\n${describeIssues(working)}`,
    }),
    betaZodTool({
      name: 'shift_item',
      description: 'Moves an item by a number of days. start_days moves the start, end_days moves the end (use the same number to move the whole item, or only end_days to stretch it). Everything that waits on it (via after) moves later by the same amount, except fixed items, which are reported instead.',
      inputSchema: z.object({
        id: z.string().describe('The item id from the file'),
        start_days: z.number().int(),
        end_days: z.number().int(),
      }),
      run: ({ id, start_days, end_days }) => {
        const doc = docNow();
        const it = doc.itemById.get(id);
        if (!it) return `No item has the id "${id}". Items without an id can be changed with edit_lines.`;
        if (it.fixed) return `"${itemTitle(doc, it)}" is a date agreed by all stakeholders. Only move it if the person explicitly asked; if so, remove "fixed" with set_flag first.`;
        progress(`Moving ${itemTitle(doc, it)}…`);
        const r = shiftItem(doc, id, start_days, end_days);
        working = r.text;
        const moved = r.moves.map((m) => `${nameOf(m.id)}: ${formatIso(m.to.start)}${m.to.end !== m.to.start ? ` .. ${formatIso(m.to.end)}` : ''}`);
        return [`Moved:\n${moved.join('\n')}`, r.blocked.length ? `Not moved because they are fixed (now at risk): ${r.blocked.map(nameOf).join(', ')}` : '', describeIssues(working)].filter(Boolean).join('\n\n');
      },
    }),
    betaZodTool({
      name: 'set_flag',
      description: 'Marks an item done/not done, or fixed (agreed by all stakeholders)/a goal that may move.',
      inputSchema: z.object({ id: z.string(), flag: z.enum(['done', 'fixed']), value: z.boolean() }),
      run: ({ id, flag, value }) => {
        const doc = docNow();
        if (!doc.itemById.get(id)) return `No item has the id "${id}".`;
        progress(`Updating ${nameOf(id)}…`);
        if (flag === 'done' && value) {
          // Nothing is done while work before it is still open.
          const before = openBefore(doc, id);
          if (before.length) return `Not marked done: ${before.map((b) => itemTitle(doc, b)).join(', ')} ${before.length === 1 ? 'comes' : 'come'} before it and ${before.length === 1 ? 'is' : 'are'} not done. Mark ${before.length === 1 ? 'it' : 'them'} done first, but only if the person said so.`;
        }
        working = flag === 'done' ? setDone(doc, id, value) : setFixed(doc, id, value);
        return `OK. ${describeIssues(working)}`;
      },
    }),
    betaZodTool({
      name: 'edit_lines',
      description: 'Replaces lines from..to (1-based, inclusive) with new text (may be several lines, or empty to delete). To insert without replacing, use to = from - 1. Returns the updated area and any problems.',
      inputSchema: z.object({
        from: z.number().int().min(1),
        to: z.number().int().min(0),
        text: z.string().describe('Replacement text; use \\n between lines'),
      }),
      run: ({ from, to, text }) => {
        try {
          progress('Editing the plan…');
          working = editLines(working, from, to, text);
        } catch (e) {
          return (e as Error).message;
        }
        const lines = working.split('\n');
        const a = Math.max(0, from - 3);
        const b = Math.min(lines.length, from + text.split('\n').length + 2);
        const area = lines.slice(a, b).map((l, i) => `${String(a + i + 1).padStart(3)}| ${l}`).join('\n');
        return `Updated:\n${area}\n\n${describeIssues(working)}`;
      },
    }),
  ];
  if (input.mode === 'options') {
    tools.push(betaZodTool({
      name: 'propose_option',
      description: 'Saves the current working copy as one replan option, then resets the working copy to the original plan.',
      inputSchema: z.object({
        title: z.string(),
        outcome: z.string(),
        summary: z.string(),
        recommended: z.boolean(),
      }),
      run: ({ title, outcome, summary, recommended }) => {
        if (working === original) return 'This option has no changes yet. Edit the plan first.';
        if (parse(working).diagnostics.length > parse(original).diagnostics.length) return `The working copy has syntax problems; fix them first.\n${describeIssues(working)}`;
        options.push({ title, outcome, summary, recommended, text: working });
        progress(`Option ${options.length}: ${title}`);
        working = original;
        return `Saved option ${options.length}. The working copy is back to the original.`;
      },
    }) as unknown as (typeof tools)[number]);
  }

  progress(input.mode === 'options' ? 'Working out options…' : 'Reading the plan…');
  let final: Anthropic.Beta.Messages.BetaMessage;
  try {
    final = await client.beta.messages.toolRunner({
      model: MODEL,
      max_tokens: 16000,
      max_iterations: 24,
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: input.mode === 'options' ? SYSTEM + OPTIONS_ADDENDUM : SYSTEM,
      tools,
      messages: [{ role: 'user', content: `${context(original, input.focus)}\n\nRequest: ${input.instruction}` }],
    }, { signal: input.signal });
  } catch (err) {
    return { ok: false, summary: '', error: describeError(err) };
  }

  if (final.stop_reason === 'refusal') return { ok: false, summary: '', error: 'Claude declined this request.' };
  const reply = final.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join(' ').trim();

  if (input.mode === 'options') {
    if (!options.length) return { ok: false, summary: reply, error: reply || 'Claude did not come up with options.' };
    if (!options.some((o) => o.recommended)) options[0]!.recommended = true;
    return { ok: true, summary: reply, options };
  }
  if (working === original) return { ok: true, summary: reply || 'Nothing needed to change.' };
  if (parse(working).diagnostics.length > parse(original).diagnostics.length) {
    return { ok: false, summary: '', error: 'Claude made an edit the file could not read, so nothing was saved. Try rephrasing the comment.' };
  }
  return { ok: true, summary: reply || 'Updated the plan.', text: working };
}

function describeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'Your Claude API key was not accepted. Check it in Settings.';
  if (err instanceof Anthropic.PermissionDeniedError) return 'This API key is not allowed to use Claude. Check your account.';
  if (err instanceof Anthropic.RateLimitError) return 'Claude is busy right now (rate limit). Try again in a minute.';
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach Claude. Check your internet connection.';
  if (err instanceof Anthropic.APIUserAbortError) return 'Cancelled.';
  if (err instanceof Anthropic.APIError) return `Claude returned an error (${err.status ?? 'unknown'}). ${err.message}`;
  return (err as Error)?.message ?? 'Something went wrong.';
}

/** Cheap check that an API key works (used when the user pastes one). */
export async function verifyApiKey(apiKey: string): Promise<boolean> {
  try {
    await new Anthropic({ apiKey }).models.retrieve(MODEL);
    return true;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return false;
    // Network problems etc.: accept the key, the real request will report the issue.
    return true;
  }
}
