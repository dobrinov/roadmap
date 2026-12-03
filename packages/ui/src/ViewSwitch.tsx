import { setBoard, setZoom, ZOOM_NAMES, ZOOMS, type ViewState } from './layout';
import { DEFAULT_REACH, REACHES, reachStop, reachText } from './overview';

/** The chart's three views: who it's for decides what it shows. */
const VIEWS = [
  {
    key: 'team', name: 'Team',
    tip: 'Use it day to day with the people doing the work: every piece of work with its dates. Slide Detail to zoom from days to quarters.',
    on: (v: ViewState) => !v.board, pick: (v: ViewState) => setZoom(v, v.zoom),
  },
  {
    key: 'management', name: 'Management',
    tip: 'Use it for leadership updates and planning reviews: what shipped, what’s coming and later, with risks and freezes.',
    on: (v: ViewState) => v.board === 'high', pick: (v: ViewState) => setBoard(v, 'high'),
  },
  {
    key: 'customers', name: 'Customers',
    tip: 'Use it when talking to customers or sharing outside: only work with a customer description, no internal detail.',
    on: (v: ViewState) => v.board === 'external', pick: (v: ViewState) => setBoard(v, 'external'),
  },
] as const;

/**
 * Team · Management · Customers, and the view's slider: on Team the detail (days to quarters), on Management how far
 * back and ahead it looks.
 */
export function ViewSwitch({ view, onView, inline }: { view: ViewState; onView: (f: (v: ViewState) => ViewState) => void; /** In a toolbar: no bar of its own. */ inline?: boolean }) {
  const stop = Math.max(0, ZOOMS.indexOf(view.zoom));
  return (
    <div className={inline ? 'viewbar inline' : 'viewbar'}>
      <div className="segmented" role="group" aria-label="View">
        {VIEWS.map((x) => (
          <button key={x.key} aria-pressed={x.on(view)} onClick={() => onView(x.pick)} data-tip={x.tip}>{x.name}</button>
        ))}
      </div>
      {!view.board && (
        <label className="detail-slider" data-tip="Left for more detail, right for a wider view ([ and ] step through it)">
          <span>Detail</span>
          <input type="range" min={0} max={ZOOMS.length - 1} step={1} value={stop} aria-valuetext={ZOOM_NAMES[view.zoom]}
            onChange={(e) => onView((v) => setZoom(v, ZOOMS[Number(e.target.value)]!))} />
          <b>{ZOOM_NAMES[view.zoom]}</b>
        </label>
      )}
      {view.board === 'high' && (
        <label className="detail-slider" data-tip="How far back Shipped and ahead Coming soon look">
          <span>Look back and ahead</span>
          <input type="range" min={0} max={REACHES.length - 1} step={1} value={reachStop(view.reach ?? DEFAULT_REACH)}
            aria-valuetext={reachText(view.reach ?? DEFAULT_REACH)}
            onChange={(e) => { const reach = REACHES[Number(e.target.value)]!.days; onView((v) => ({ ...v, reach })); }} />
          <b>{reachText(view.reach ?? DEFAULT_REACH)}</b>
        </label>
      )}
    </div>
  );
}
