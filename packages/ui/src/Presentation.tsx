import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  type Doc, type Issue, countable, describeChanges, docToday, formatLong, formatShort, itemTitle, parse,
} from '@gantt/core';
import { ChartSvg } from './ChartSvg';
import { computeLayout, isUndecidedVision } from './layout';
import type { Platform, Revision } from './platform';
import type { Theme } from './theme';
import { Icon } from './icons';

interface Slide {
  key: string;
  render: () => ReactNode;
}

export function Presentation({ doc, issues, theme, logo, platform, path, onExit, company }: {
  doc: Doc; issues: Issue[]; theme: Theme; logo: string | null; platform: Platform; path: string; onExit: () => void; company?: boolean;
}) {
  const [i, setI] = useState(0);
  const [baseline, setBaseline] = useState<Revision | null>(null);

  useEffect(() => {
    platform.setFullscreen(true);
    platform.history(path).then((h) => setBaseline(h.find((r) => r.baseline) ?? null)).catch(() => {});
    return () => platform.setFullscreen(false);
  }, [platform, path]);

  const today = docToday(doc);
  const launches = doc.items
    .filter((it) => doc.phaseById.get(it.phase)?.style === 'milestone' && it.start >= today)
    .sort((a, b) => a.start - b.start);
  const risks = countable(issues).filter((x) => x.severity === 'error' || x.severity === 'warning');
  const visions = doc.visions.filter((v) => !isUndecidedVision(v) && v.initiatives.some((ini) => ini.items.length));
  const undecided = doc.initiatives.filter((ini) => ini.maybe);

  const chart = (onlyVision?: string, zoom: 'month' | 'quarter' = 'month') => {
    const layout = computeLayout(doc, { zoom, collapsed: {}, hiddenPhases: {}, onlyVision, company }, issues);
    return (
      <div className="slide-chart">
        <ChartSvg doc={doc} layout={layout} theme={theme} header={false} legend={!onlyVision} labelWidth={300} />
      </div>
    );
  };

  const slides: Slide[] = useMemo(() => {
    const s: Slide[] = [];
    s.push({
      key: 'title',
      render: () => (
        <div className="slide title-slide">
          {logo && <img src={logo} alt="" className="slide-logo" />}
          <h1>{doc.title ?? 'Plan'}</h1>
          <p className="muted">{[doc.brand.name, `As of ${formatLong(today)}`].filter(Boolean).join(' · ')}</p>
          <div className="stats">
            <div><b>{visions.length}</b><span>visions</span></div>
            <div><b>{doc.initiatives.filter((x) => !x.maybe).length}</b><span>initiatives</span></div>
            <div><b>{launches.filter((l) => l.start - today <= 90).length}</b><span>launches in 90 days</span></div>
            <div><b style={{ color: risks.length ? theme.risk : undefined }}>{risks.length}</b><span>risks</span></div>
          </div>
        </div>
      ),
    });
    s.push({ key: 'overview', render: () => <div className="slide"><h2>The year at a glance</h2>{chart(undefined, 'quarter')}</div> });
    for (const v of visions) {
      s.push({ key: v.id, render: () => <div className="slide"><h2>{v.title}</h2>{chart(v.id, 'month')}</div> });
    }
    if (launches.length) {
      s.push({
        key: 'launches',
        render: () => (
          <div className="slide">
            <h2>Upcoming launches</h2>
            <div className="slide-list">
              {launches.slice(0, 8).map((l) => (
                <div key={l.id} className="slide-row">
                  <span className="when">{formatShort(l.start)}{l.tentative ? '?' : ''}</span>
                  <span className="what">{itemTitle(doc, l)}</span>
                  <span className="tag">{l.fixed ? <><Icon name="lock" size={12} /> Committed</> : l.tentative ? 'Tentative' : 'Target'}</span>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }
    if (risks.length) {
      s.push({
        key: 'risks',
        render: () => (
          <div className="slide">
            <h2>Risks and blockers</h2>
            <div className="slide-list">
              {risks.slice(0, 6).map((r) => (
                <div key={r.id} className="slide-row">
                  <span className="dot" style={{ background: r.severity === 'error' ? theme.risk : theme.watch }} />
                  <span className="what">{r.title}<small>{r.detail}</small></span>
                </div>
              ))}
            </div>
          </div>
        ),
      });
    }
    if (baseline) {
      const changes = describeChanges(parse(baseline.text), doc);
      if (changes.length) {
        s.push({
          key: 'changes',
          render: () => (
            <div className="slide">
              <h2>What changed since “{baseline.baseline}”</h2>
              <div className="slide-list">
                {changes.slice(0, 8).map((c, k) => (
                  <div key={k} className="slide-row"><span className="what">{c.what}</span><s>{c.from}</s><b>{c.to}</b></div>
                ))}
              </div>
            </div>
          ),
        });
      }
    }
    if (undecided.length) {
      s.push({
        key: 'undecided',
        render: () => (
          <div className="slide">
            <h2>Still deciding</h2>
            <div className="slide-list">
              {undecided.map((u) => (
                <div key={u.id} className="slide-row"><span className="what">{u.title}</span><span className="tag">{u.maybe?.text ? `Maybe ${u.maybe.text}` : 'No date yet'}</span></div>
              ))}
            </div>
          </div>
        ),
      });
    }
    return s;
  }, [doc, issues, theme, logo, baseline]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onExit();
      else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); setI((n) => Math.min(slides.length - 1, n + 1)); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setI((n) => Math.max(0, n - 1));
      else if (e.key === 'Home') setI(0);
      else if (e.key === 'End') setI(slides.length - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slides.length, onExit]);

  const slide = slides[Math.min(i, slides.length - 1)]!;
  return (
    <div className="presentation" role="dialog" aria-label="Presentation">
      <div className="accent-bar" />
      <div className="slide-wrap" onClick={(e) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        if (e.clientX > r.left + r.width * 0.5) setI((n) => Math.min(slides.length - 1, n + 1)); else setI((n) => Math.max(0, n - 1));
      }}>
        {slide.render()}
      </div>
      <div className="present-bar">
        {logo && i > 0 && <img src={logo} alt="" className="logo" />}
        <span className="faint small">{doc.title}</span>
        <span className="grow" />
        <button className="icon-btn small" aria-label="Previous slide" onClick={() => setI(Math.max(0, i - 1))}><Icon name="left" size={14} /></button>
        <span className="small">{i + 1} / {slides.length}</span>
        <button className="icon-btn small" aria-label="Next slide" onClick={() => setI(Math.min(slides.length - 1, i + 1))}><Icon name="right" size={14} /></button>
        <button className="link small" onClick={onExit}>Exit (Esc)</button>
      </div>
    </div>
  );
}
