import { uiPhaseColors } from '../theme';
import { useEffect, useRef, useState } from 'react';
import {
  type Doc, type Freeze, type LaneMode, type PhaseStyle, COLOR_NAMES, MONTHS, calmColor, MONTHS_LONG, addPhase, dayFromYMD, docRange, docToday, formatIso, formatLong, formatShort,
  freezeStops, parse, parseIso, removePhase, setBufferRule, setFreeze, setPhase, setRange as setPlanRange, upsertDirective, ymd,
} from '@gantt/core';
import type { Platform, Settings } from '../platform';
import { Icon } from '../icons';
import { ClaudeSetupBody } from '../ClaudeSetup';
import { isUndecidedVision } from '../layout';

export type CustomiseTab = 'process' | 'timeline' | 'look' | 'rules' | 'claude' | 'app' | 'file';

const TABS: Array<{ id: CustomiseTab; name: string; icon: string }> = [
  { id: 'process', name: 'Process', icon: 'layers' },
  { id: 'timeline', name: 'Timeline', icon: 'history' },
  { id: 'look', name: 'Look', icon: 'image' },
  { id: 'rules', name: 'Rules', icon: 'check' },
  { id: 'claude', name: 'Claude', icon: 'sparkle' },
  { id: 'app', name: 'App', icon: 'sliders' },
  { id: 'file', name: 'File', icon: 'code' },
];
const STYLES: Array<[PhaseStyle, string]> = [['solid', 'Bar'], ['dashed', 'Dashed bar'], ['hatched', 'Striped (waiting)'], ['milestone', 'Milestone']];
const FONTS = ['', 'Inter', 'IBM Plex Sans', 'Roboto', 'Source Sans 3', 'Georgia', 'Helvetica Neue'];
const ACCENTS = ['#18181B', '#3B5BDB', '#0F766E', '#7C3AED', '#BE185D', '#C2410C'];

/** Everything about a plan you can change, in one place. Each setting says what it does; the defaults are marked. */
export function CustomiseDialog({ platform, settings, onSettings, doc, text, path, fileName, tab: initial = 'process', focusFreeze, onPlanChange, onClose }: {
  platform: Platform; settings: Settings; onSettings: (s: Settings) => void; doc: Doc; text: string; path: string; fileName: string;
  tab?: CustomiseTab; /** The line of the freeze to open on (clicked on the chart). */ focusFreeze?: number | null;
  onPlanChange: (text: string, message: string) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<CustomiseTab>(initial);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal customise" role="dialog" aria-label="Customise">
        <div className="modal-head">
          <h2>Customise {doc.title ?? 'this plan'}</h2>
          <span className="faint small hide-s">{tab === 'app' || tab === 'claude' ? 'For the app: every plan, on this computer' : `Saved in ${fileName}, so it travels with the plan`}</span>
          <button className="icon-btn close-btn" aria-label="Close" onClick={onClose}><Icon name="close" size={16} strokeWidth={1.75} /></button>
        </div>
        <div className="cust">
          <nav aria-label="Sections">
            {TABS.map((t) => <button key={t.id} aria-current={tab === t.id} onClick={() => setTab(t.id)}><Icon name={t.icon} size={14} /> {t.name}</button>)}
          </nav>
          <div className="pane">
            {tab === 'process' && <ProcessPane doc={doc} onPlanChange={onPlanChange} />}
            {tab === 'timeline' && <TimelinePane doc={doc} text={text} focusFreeze={focusFreeze} onPlanChange={onPlanChange} />}
            {tab === 'look' && <LookPane platform={platform} settings={settings} onSettings={onSettings} doc={doc} text={text} path={path} onPlanChange={onPlanChange} />}
            {tab === 'rules' && <RulesPane doc={doc} onPlanChange={onPlanChange} onProcess={() => setTab('process')} />}
            {tab === 'claude' && <ClaudePane platform={platform} settings={settings} onSettings={onSettings} />}
            {tab === 'app' && <AppPane platform={platform} settings={settings} onSettings={onSettings} />}
            {tab === 'file' && <FilePane text={text} fileName={fileName} platform={platform} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="setrow">
      <div className="sl"><b>{title}</b>{hint && <small>{hint}</small>}</div>
      <div className="sr">{children}</div>
    </div>
  );
}

function NameInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input value={v} aria-label="Phase name" onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() && v.trim() !== value && onCommit(v.trim())} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
}

/** A phase's swatch; click it for every calm colour to pick from. */
function ColorPicker({ phase, onPick }: { phase: Doc['phases'][number]; onPick: (color: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc, true); };
  }, [open]);
  const swatch = (color: string) => {
    const c = uiPhaseColors(color);
    return phase.style === 'milestone'
      ? <span className="sw-ms" style={{ background: c.border, borderColor: c.border }} />
      : <span className={`sw-bar ${phase.style}`} style={{ background: c.fill, borderColor: c.border }} />;
  };
  const current = calmColor(phase.color);
  return (
    <div className="color-pick" ref={ref}>
      <button className="cbtn" aria-label={`Colour of ${phase.name}: ${phase.color}`} aria-expanded={open} data-tip="Change colour" onClick={() => setOpen((o) => !o)}>
        {swatch(phase.color)}
      </button>
      {open && (
        <div className="color-pop" role="listbox" aria-label={`Colours for ${phase.name}`}>
          {COLOR_NAMES.map((color) => (
            <button key={color} role="option" aria-selected={color === current} className={color === current ? 'on' : ''} data-tip={color} aria-label={color}
              onClick={() => { setOpen(false); if (color !== phase.color) onPick(color); }}>
              {swatch(color)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ProcessPane({ doc, onPlanChange }: { doc: Doc; onPlanChange: (t: string, m: string) => void }) {
  const used = new Set(doc.items.map((i) => i.phase));
  const change = (id: string, patch: Parameters<typeof setPhase>[2], msg: string) => onPlanChange(setPhase(doc, id, patch), msg);
  return (
    <>
      <h3>Process</h3>
      <p className="lead">The phases your work goes through{doc.processName ? `, from “${doc.processName}”` : ''}. Colours stay calm on purpose: red, pink, orange and yellow are kept for problems.</p>
      <div className="phase-ed">
        {doc.phases.map((p) => {
          return (
            <div key={p.id} className="phase-ed-row">
              <ColorPicker phase={p} onPick={(color) => change(p.id, { color }, `${p.name} is now ${color}`)} />
              <NameInput value={p.name} onCommit={(v) => change(p.id, { name: v }, `Renamed ${p.name} to ${v}`)} />
              <select value={p.style} aria-label={`How ${p.name} is drawn`} onChange={(e) => change(p.id, { style: e.target.value as PhaseStyle }, `${p.name} is drawn as a ${STYLES.find((s) => s[0] === e.target.value)![1].toLowerCase()}`)}>
                {STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <button className="mini-toggle" aria-pressed={p.required} data-tip="Required phases are checked on every initiative"
                onClick={() => change(p.id, { required: !p.required }, `${p.name} is now ${p.required ? 'optional' : 'required'}`)}>{p.required ? 'Required' : 'Optional'}</button>
              <button className="mini-toggle" aria-pressed={p.anywhere} data-tip="Can happen at any point, like a wait on someone else"
                onClick={() => change(p.id, { anywhere: !p.anywhere }, `${p.name} ${p.anywhere ? 'follows the order' : 'can happen any time'}`)}>Any time</button>
              <button className="icon-btn small" aria-label={`Remove ${p.name}`} disabled={used.has(p.id)} data-tip={used.has(p.id) ? 'In use, so it can’t be removed' : 'Remove'}
                onClick={() => onPlanChange(removePhase(doc, p.id), `Removed the ${p.name} phase`)}><Icon name="trash" size={13} /></button>
            </div>
          );
        })}
      </div>
      <div className="row gap">
        <button className="small" onClick={() => {
          const taken = new Set(doc.phases.map((p) => p.color));
          onPlanChange(addPhase(doc, { name: 'New phase', color: COLOR_NAMES.find((c) => !taken.has(c)) ?? 'slate' }).text, 'Added a phase');
        }}><Icon name="plus" size={12} /> Add a phase</button>
        <span className="faint small">Phases in use can’t be removed.</span>
      </div>
    </>
  );
}

const monthValue = (d: number) => { const { year, month0 } = ymd(d); return `${year}-${String(month0 + 1).padStart(2, '0')}`; };
const fromMonth = (v: string) => { const [y, m] = v.split('-').map(Number); return dayFromYMD(y!, m! - 1, 1); };

function TimelinePane({ doc, text, focusFreeze, onPlanChange }: { doc: Doc; text: string; focusFreeze?: number | null; onPlanChange: (t: string, m: string) => void }) {
  const r = docRange(doc);
  // setPlanRange writes the line unquoted and writes years into dates that would otherwise read as another year,
  // so changing what the chart shows never moves work.
  const current = () => (doc.text === text ? doc : parse(text, { today: doc.today }));
  const setRange = (s: number, e: number) => onPlanChange(setPlanRange(current(), { start: s, end: e }), `The chart shows ${MONTHS[ymd(s).month0]} ${ymd(s).year} to ${MONTHS[ymd(e).month0]} ${ymd(e).year}`);
  const lanes: Array<[LaneMode, string, string, Array<[number, number, number]>]> = [
    ['auto', 'Auto', 'One line, extra lanes only where phases overlap', [[0, 40, 0], [44, 90, 0], [60, 85, 1]]],
    ['one', 'One line', 'Everything on one line, even when phases overlap', [[0, 40, 0], [44, 90, 0], [60, 85, 0]]],
    ['split', 'A lane per phase', 'Each phase on its own line', [[0, 40, 0], [44, 90, 1], [60, 85, 2]]],
  ];
  return (
    <>
      <h3>Timeline</h3>
      <p className="lead">What the chart shows and how it lays work out.</p>
      <Row title="Dates shown" hint={doc.range ? 'Fixed months. Work outside them is cut off at the edges.' : 'From the first piece of work to the last. The chart opens on today.'}>
        <div className="segmented">
          <button aria-pressed={!doc.range} onClick={() => doc.range && onPlanChange(setPlanRange(current(), null), 'The chart now fits the whole plan')}>Fit the plan</button>
          <button aria-pressed={!!doc.range} onClick={() => !doc.range && setRange(r.start, r.end)}>Fixed months</button>
        </div>
      </Row>
      {doc.range && (
        <Row title="From and to">
          <div className="row gap">
            <input type="month" value={monthValue(r.start)} aria-label="First month" onChange={(e) => e.target.value && setRange(fromMonth(e.target.value), r.end)} />
            <span className="faint">to</span>
            <input type="month" value={monthValue(r.end)} aria-label="Last month" onChange={(e) => e.target.value && setRange(r.start, fromMonth(e.target.value))} />
          </div>
        </Row>
      )}
      {doc.today !== undefined && (
        <Row title="Today" hint={`The plan is pinned to ${formatLong(doc.today)}: the Today line, what's late and every status are worked out as if it were that day.`}>
          <button className="primary" onClick={() => onPlanChange(upsertDirective(text, ['today'], null), 'Today follows the real date')}>Use the real date</button>
        </Row>
      )}
      <Row title="Financial year starts in" hint="Sets the quarters in the Quarters view: Q1 starts in this month.">
        <select value={doc.yearStart} onChange={(e) => {
          const m = Number(e.target.value);
          onPlanChange(upsertDirective(text, ['year', 'starts'], m ? MONTHS[m]! : null), m ? `The year starts in ${MONTHS_LONG[m]}` : 'The year starts in January');
        }}>
          {MONTHS_LONG.map((name, m) => <option key={name} value={m}>{name}{m === 0 ? ' (calendar year)' : ''}</option>)}
        </select>
      </Row>
      <FreezesEditor doc={current()} focus={focusFreeze} onPlanChange={onPlanChange} />
      <div className="field">
        <span className="lab">Lanes for each initiative</span>
        <div className="lanepick">
          {lanes.map(([v, l, d, bars]) => (
            <button key={v} aria-pressed={doc.lanes === v} onClick={() => onPlanChange(upsertDirective(text, ['lanes'], v === 'auto' ? null : v), `Lanes: ${l.toLowerCase()}`)}>
              <span className="ill" aria-hidden="true">{bars.map(([a, b, ln], k) => <i key={k} style={{ left: `${a}%`, width: `${b - a}%`, top: ln * 9 + 4, background: uiPhaseColors(['violet', 'blue', 'green'][k]!).border }} />)}</span>
              <span><b>{l}</b>{v === 'auto' && <span className="tag rec">Recommended</span>}</span>
              <small className="muted">{d}</small>
            </button>
          ))}
        </div>
        <span className="faint small">One initiative can differ: choose its lanes in its panel.</span>
      </div>
    </>
  );
}

/**
 * Release freezes: days when some kinds of work (launches, unless you choose others) must not happen. Each one says
 * what it covers (the whole plan or one goal) and which phases clash with it.
 */
function FreezesEditor({ doc, focus, onPlanChange }: { doc: Doc; focus?: number | null; onPlanChange: (t: string, m: string) => void }) {
  const goals = doc.visions.filter((v) => !isUndecidedVision(v) && /^#\s/.test(doc.lines[v.line]?.trim() ?? ''));
  const specOf = (f: Freeze) => ({ name: f.name, start: f.start, end: f.end, visionId: f.visionIds?.length === 1 ? f.visionIds[0]! : null, stops: f.stops ?? null });
  const change = (f: Freeze, patch: Partial<ReturnType<typeof specOf>>, msg: string) => onPlanChange(setFreeze(doc, f.line, { ...specOf(f), ...patch }), msg);
  const add = () => {
    const start = docToday(doc) + 14;
    onPlanChange(setFreeze(doc, null, { name: 'Release freeze', start, end: start + 13 }), 'Added a release freeze');
  };
  return (
    <div className="field freezes" style={{ paddingBottom: 12, marginBottom: 4, borderBottom: '1px solid var(--grid)' }}>
      <span className="lab">Release freezes</span>
      <span className="faint small">Days when some work must not happen, such as a holiday code freeze. Work of the kinds a freeze stops is flagged when it overlaps it.</span>
      {doc.freezes.map((f) => {
        const stops = freezeStops(doc, f);
        const goal = f.visionIds?.length === 1 ? f.visionIds[0]! : '';
        return (
          <div key={f.line} className={`freeze-ed${focus === f.line ? ' focus' : ''}`}>
            <div className="freeze-ed-top">
              <FreezeName value={f.name} autoFocus={focus === f.line} onCommit={(v) => change(f, { name: v }, `Renamed the ${f.name} to ${v}`)} />
              <input type="date" aria-label={`${f.name} starts`} value={formatIso(f.start)} onChange={(e) => {
                const d = parseIso(e.target.value);
                if (d !== null) change(f, { start: d, end: Math.max(d, f.end) }, `The ${f.name} starts ${formatShort(d)}`);
              }} />
              <span className="faint">to</span>
              <input type="date" aria-label={`${f.name} ends`} value={formatIso(f.end)} min={formatIso(f.start)} onChange={(e) => {
                const d = parseIso(e.target.value);
                if (d !== null) change(f, { end: Math.max(d, f.start) }, `The ${f.name} ends ${formatShort(d)}`);
              }} />
              <button className="icon-btn small" aria-label={`Remove the ${f.name}`} data-tip="Remove" onClick={() => onPlanChange(setFreeze(doc, f.line, null), `Removed the ${f.name}`)}><Icon name="trash" size={13} /></button>
            </div>
            <div className="freeze-ed-row">
              <span className="faint small">Covers</span>
              <select aria-label={`What the ${f.name} covers`} value={goal} disabled={!!f.visionIds && f.visionIds.length > 1} onChange={(e) => {
                const v = e.target.value || null;
                change(f, { visionId: v }, v ? `The ${f.name} is now for ${goals.find((x) => x.id === v)?.title}` : `The ${f.name} is now for the whole plan`);
              }}>
                <option value="">The whole plan</option>
                {goals.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
              </select>
            </div>
            <div className="freeze-ed-row">
              <span className="faint small">Stops</span>
              <div className="row gap wrap">
                {doc.phases.map((p) => {
                  const on = stops.includes(p.id);
                  return (
                    <button key={p.id} className="mini-toggle" aria-pressed={on}
                      onClick={() => change(f, { stops: on ? stops.filter((x) => x !== p.id) : [...stops, p.id] }, `The ${f.name} ${on ? 'no longer stops' : 'stops'} ${p.name}`)}>{p.name}</button>
                  );
                })}
              </div>
            </div>
            {stops.length === 0 && <span className="faint small">Stops nothing: it's shown on the chart, but nothing is flagged.</span>}
          </div>
        );
      })}
      <div className="row gap"><button className="small" onClick={add}><Icon name="plus" size={12} /> Add a freeze</button></div>
    </div>
  );
}

function FreezeName({ value, autoFocus, onCommit }: { value: string; autoFocus?: boolean; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input value={v} aria-label="Freeze name" autoFocus={autoFocus} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() && v.trim() !== value && onCommit(v.trim())} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
}

function LookPane({ platform, settings, onSettings, doc, text, path, onPlanChange }: {
  platform: Platform; settings: Settings; onSettings: (s: Settings) => void; doc: Doc; text: string; path: string; onPlanChange: (t: string, m: string) => void;
}) {
  const setBrand = (k: string, v: string | null, msg: string) => onPlanChange(upsertDirective(text, ['brand', k], v || null), msg);
  const [name, setName] = useState(doc.brand.name ?? '');
  useEffect(() => setName(doc.brand.name ?? ''), [doc.brand.name]);
  const accent = doc.brand.accent;
  return (
    <>
      <h3>Look</h3>
      <p className="lead">Branding for this plan, its exports and presentations.</p>
      <Row title="Name on exports" hint="Shown on presentations and exported files.">
        <input value={name} placeholder={settings.brand.name ?? 'e.g. Acme Payments'} aria-label="Name on exports" onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() !== (doc.brand.name ?? '') && setBrand('name', name.trim(), 'Changed the name on exports')} />
      </Row>
      <Row title="Logo" hint="Shown in the top bar and on slides.">
        <div className="row gap">
          <button className="small" onClick={async () => { const ref = await platform.pickLogo(path); if (ref) setBrand('logo', ref, 'Changed the logo'); }}><Icon name="image" size={13} /> {doc.brand.logo ? 'Change…' : 'Choose…'}</button>
          {doc.brand.logo && <button className="link small" onClick={() => setBrand('logo', null, 'Removed the logo')}>Remove</button>}
        </div>
      </Row>
      <Row title="Accent colour" hint="Selection, highlights and buttons.">
        <div className="colors">
          {ACCENTS.map((c) => <button key={c} className="cdot" style={{ background: c }} aria-label={c} aria-pressed={accent?.toUpperCase() === c} onClick={() => setBrand('accent', c, 'Changed the accent colour')} />)}
          <label className="cdot custom" data-tip="Any colour"><input type="color" value={accent ?? '#18181B'} aria-label="Any colour" onChange={(e) => setBrand('accent', e.target.value.toUpperCase(), 'Changed the accent colour')} /></label>
          {accent && <button className="link small" onClick={() => setBrand('accent', null, 'Reset the accent colour')}>Reset</button>}
        </div>
      </Row>
      <Row title="Font">
        <select value={doc.brand.font ?? ''} onChange={(e) => setBrand('font', e.target.value, 'Changed the font')}>
          {FONTS.map((f) => <option key={f} value={f}>{f || 'Default'}</option>)}
        </select>
      </Row>
      <Row title="Use this look for new plans" hint="Saves the name, colour, font and logo as defaults for plans that don't set their own.">
        <button className="small" onClick={async () => {
          const logo = doc.brand.logo ? await platform.resolveAsset(path, doc.brand.logo) : settings.logo ?? null;
          onSettings(await platform.setSettings({ brand: { ...settings.brand, name: doc.brand.name ?? settings.brand.name, accent: doc.brand.accent ?? settings.brand.accent, font: doc.brand.font ?? settings.brand.font }, logo }));
        }}>Make default</button>
      </Row>
    </>
  );
}

/** Settings for the app itself, the same for every plan. */
function AppPane({ platform, settings, onSettings }: { platform: Platform; settings: Settings; onSettings: (s: Settings) => void }) {
  return (
    <>
      <h3>App</h3>
      <p className="lead">The same for every plan you open on this computer.</p>
      <Row title="Appearance" hint="Light, dark, or whatever your computer uses.">
        <div className="segmented">
          {([['system', 'Match the system'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([v, l]) => <button key={v} aria-pressed={settings.theme === v} onClick={async () => onSettings(await platform.setSettings({ theme: v }))}>{l}</button>)}
        </div>
      </Row>
    </>
  );
}

function RulesPane({ doc, onPlanChange, onProcess }: { doc: Doc; onPlanChange: (t: string, m: string) => void; onProcess: () => void }) {
  const rule = doc.rules.find((r) => r.kind === 'buffer');
  const milestones = doc.phases.filter((p) => p.style === 'milestone');
  const phase = rule?.phase ?? milestones[milestones.length - 1]?.id ?? doc.phases[doc.phases.length - 1]?.id ?? 'launch';
  const days = rule?.days ?? 14;
  const name = doc.phaseById.get(phase)?.name ?? phase;
  return (
    <>
      <h3>Rules</h3>
      <p className="lead">What plan health checks for.</p>
      <Row title={`Buffer before ${name}`} hint="Warns when a launch has less room than this after the work before it.">
        <div className="row gap">
          {rule && (
            <>
              <select value={days} aria-label="How much buffer" onChange={(e) => onPlanChange(setBufferRule(doc, { days: Number(e.target.value), phase }), `Buffer before ${name}: ${Number(e.target.value) / 7} weeks`)}>
                {[7, 14, 21, 28].map((d) => <option key={d} value={d}>{d / 7} week{d === 7 ? '' : 's'}</option>)}
              </select>
              {milestones.length > 1 && (
                <select value={phase} aria-label="Before which phase" onChange={(e) => onPlanChange(setBufferRule(doc, { days, phase: e.target.value }), `Buffer before ${doc.phaseById.get(e.target.value)?.name}`)}>
                  {milestones.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              )}
            </>
          )}
          <button className="switch-btn" role="switch" aria-checked={!!rule} aria-label={`Buffer before ${name}`}
            onClick={() => onPlanChange(setBufferRule(doc, rule ? null : { days, phase }), rule ? 'Turned off the buffer rule' : `Buffer before ${name}: ${days / 7} weeks`)}>
            <span className="switch" data-on={!!rule} />
          </button>
        </div>
      </Row>
      <Row title="Required phases" hint="Notes when an initiative skips a phase your process marks as required.">
        <button className="link small" onClick={onProcess}>Choose them in Process</button>
      </Row>
      <Row title="Late work, clashes, blocked work and timeframes" hint="Always checked. These are facts about the plan, not preferences.">
        <span className="tag">Always on</span>
      </Row>
    </>
  );
}

function ClaudePane({ platform, settings, onSettings }: { platform: Platform; settings: Settings; onSettings: (s: Settings) => void }) {
  const mode = settings.claudeApply ?? 'preview';
  return (
    <>
      <h3>Claude</h3>
      <p className="lead">Tell Claude what changed, at the bottom of the chart, and it edits the plan for you.</p>
      <ClaudeSetupBody platform={platform} settings={settings} onSettings={onSettings} />
      {settings.claude.state === 'ready' && (
      <div className="field">
        <span className="lab">When Claude suggests a change</span>
        <div className="presets" role="radiogroup">
          <button className="preset" role="radio" aria-checked={mode === 'preview'} onClick={async () => onSettings(await platform.setSettings({ claudeApply: 'preview' }))}>
            <span className="radio" /><span className="grow"><span className="pn">Show me first</span> <span className="tag rec">Recommended</span><small>See what moves on the chart, then apply or discard it.</small></span>
          </button>
          <button className="preset" role="radio" aria-checked={mode === 'auto'} onClick={async () => onSettings(await platform.setSettings({ claudeApply: 'auto' }))}>
            <span className="radio" /><span className="grow"><span className="pn">Apply straight away</span><small>Faster. Every change can still be undone, and shows in History.</small></span>
          </button>
        </div>
      </div>
      )}
      {settings.claude.state === 'ready' && (
      <Row title="Read your connected apps" hint="Claude can look up dates, status and dependencies in Jira, Confluence, Slack and your meetings, using the apps connected to your Claude account. It can only read: it never posts, edits or creates anything there.">
        <button className="switch-btn" role="switch" aria-checked={!!settings.claudeReadApps} aria-label="Read your connected apps"
          onClick={async () => onSettings(await platform.setSettings({ claudeReadApps: !settings.claudeReadApps }))}>
          <span className="switch" data-on={!!settings.claudeReadApps} />
        </button>
      </Row>
      )}
      {settings.claude.state === 'ready' && (
      <Row title="Agreed dates" hint="Claude never moves a date everyone agreed on unless you ask for that date to change.">
        <span className="tag">Always on</span>
      </Row>
      )}
    </>
  );
}

function FilePane({ text, fileName, platform }: { text: string; fileName: string; platform: Platform }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <h3>File</h3>
      <p className="lead">This is the whole plan. Edit it in any text editor, keep it in git, or ask Claude Code to change it. The app picks up changes straight away and keeps them in History.</p>
      <div className="row gap"><Icon name="file" size={14} /><span className="small">{fileName}</span><span className="grow" />
        <button className="small" onClick={() => { navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setCopied(false)); }}><Icon name="copy" size={13} /> {copied ? 'Copied' : 'Copy'}</button>
        {/* In the browser the plan isn't a file on this computer: download it to edit it here, then open it again to replace it. */}
        {platform.kind === 'web' && <button className="small" onClick={() => void platform.saveExport(fileName, 'plan', text)}><Icon name="export" size={13} /> Download</button>}
      </div>
      <pre className="filetext">{text}</pre>
    </>
  );
}
