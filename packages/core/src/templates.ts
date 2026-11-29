import { type Day, MONTHS, addMonths, todayDay, ymd } from './dates';
import type { ProcessTemplate } from './process';
import type { Phase } from './types';

const pad = (s: string, n: number) => s + ' '.repeat(Math.max(1, n - s.length));

export function phaseLine(p: Omit<Phase, 'line'>): string {
  const flags = [p.style, p.required ? 'required' : 'optional', p.anywhere ? 'anywhere' : ''].filter(Boolean).join(' ');
  return `phase ${pad(p.id, 10)}${pad(`"${p.name}"`, 17)}${pad(p.color, 8)}${flags}`;
}

export interface NewPlanOptions {
  title: string;
  process: ProcessTemplate;
  /** First month shown. Defaults to this month. */
  start?: Day;
  months?: number;
  brandName?: string;
}

/** Text for a brand-new plan file. */
export function newPlanText(opts: NewPlanOptions): string {
  const start = opts.start ?? addMonths(todayDay(), 0);
  const end = addMonths(start, opts.months ?? 6) - 1;
  const s = ymd(start), e = ymd(end);
  const lines = [
    `plan "${opts.title.replace(/"/g, "'")}"`,
    `range ${MONTHS[s.month0]} ${s.year} .. ${MONTHS[e.month0]} ${e.year}`,
    ...(opts.brandName ? [`brand name "${opts.brandName}"`] : []),
    '',
    `process "${opts.process.name}"`,
    ...opts.process.phases.map(phaseLine),
    '',
    '# Your first vision',
    '## Your first initiative',
    '',
  ];
  return lines.join('\n');
}

/**
 * The example shown in the app: Example Inc., an online grocer, with four teams. It is built
 * to show the situations a plan gets into: shipped and finished work, late external
 * waits, a blocked initiative and everything it holds up, forks and joins, links between
 * areas and teams (including one that clashes), work running in parallel, lane choices,
 * committed, tentative and soft dates, a launch too close to its beta, and undecided ideas.
 */
export const SAMPLE_PLAN = `plan "Shopping roadmap"
range Aug 2026 .. Jul 2027
today 2026-11-27
year starts Feb
brand name "Example Inc."
rule buffer 2w before launch

process "Discovery → Design → Build → Beta → Launch"
phase discovery "Discovery"      blue    dashed   optional
phase design    "Design"         blue    solid    optional
phase build     "Build"          blue    solid    required
phase wait      "External wait"  indigo  hatched  optional anywhere
phase beta      "Beta"           green   solid    optional
phase launch    "Launch"         green   milestone required

# Checkout that never gets in the way
## One-tap reorder
design    Aug 3 .. Aug 21     reorder-design   done
build     Aug 24 .. Oct 2     reorder-build    after reorder-design  done
launch    Oct 13              reorder-launch   after reorder-build   done

## Apple Pay and Google Pay
build     Sep 7 .. Oct 16     wallets-build    done
wait      Oct 19 .. Nov 13    apple-review     "Apple Pay merchant review"  by Apple   after wallets-build
wait      Oct 19 .. Nov 6     google-review    "Google Pay review"          by Google  after wallets-build  done
beta      Nov 30 .. Jan 8     wallets-beta     after apple-review google-review
launch    Jan 14              wallets-launch   after wallets-beta  fixed

## Substitutions you approve  Oct .. Mar 2027
discovery Oct 5 .. Oct 30     subs-discovery
design    Nov 2 .. Dec 4      subs-design
build     Dec 7 .. Feb 12     subs-build       after subs-design data:sub-model
beta      Feb 15 .. Mar 19    subs-beta        after subs-build
launch    Apr 6?              subs-launch      after subs-beta

# Grow the weekly shop
## Family accounts  lanes split
discovery Sep 14 .. Oct 9     family-discovery  done
design    Oct 12 .. Nov 20    family-design    after family-discovery  done
build     Dec 16 .. ~Feb 26   family-build     after family-design platform:shared-identity
beta      Mar 1 .. Apr 2      family-beta      after family-build wallets-launch
launch    Apr 19              family-launch    after family-beta

## Loyalty points  blocked "Finance hasn't agreed how points are accounted for"
discovery Nov 9 .. Dec 4      loyalty-discovery
build     Jan 4 .. Mar 12     loyalty-build    after loyalty-discovery
launch    Mar 29              loyalty-launch   after loyalty-build

## Gift cards  Apr .. Jun 2027

## Personalised offers
build     Jun 1 2027 .. Jul 9 2027   offers-build   after loyalty-launch data:offer-model
launch    Jul 26 2027         offers-launch    after offers-build

# Delivery promises customers can trust
## Live order tracking  Dec .. Mar 2027
design    Oct 5 .. Oct 30     tracking-design  done
build     Dec 2 .. Jan 15     tracking-build   after tracking-design delivery:driver-app-gps
wait      Dec 1 .. Jan 22     maps-licence     "Maps licence renewal"  by Mapbox
beta      Jan 25 .. Feb 19    tracking-beta    after tracking-build maps-licence
launch    Mar 8               tracking-launch  after tracking-beta  fixed

## Delivery slot picker  lanes one
design    Jan 4 .. Feb 26     slots-design
build     Feb 16 .. Mar 19    slots-build      after delivery:slot-engine
launch    Apr 5               slots-launch     after slots-build

# Undecided
## Recipe bundles             maybe Apr .. Jun 2027
## Grocery subscriptions      maybe May .. Jul 2027
## Click and collect lockers  maybe
`;

export const SAMPLE_DELIVERY = `plan "Delivery roadmap"
range Aug 2026 .. Jul 2027
today 2026-11-27
year starts Feb
brand name "Example Inc."

process "Scope → Build → Pilot → Rollout"
phase scope    "Scope"          blue    dashed   optional
phase build    "Build"          blue    solid    required
phase wait     "External wait"  indigo  hatched  optional anywhere
phase pilot    "Pilot"          green   solid    optional
phase rollout  "Rollout"        green   milestone required

# Every slot on time
## Driver app with live GPS
build    Aug 10 .. Oct 23     driver-build     done
pilot    Oct 26 .. Nov 20     driver-pilot     "Pilot in 3 stores"         after driver-build  done
rollout  Dec 1                driver-app-gps   "Driver app in all stores"  after driver-pilot  fixed

## Slot engine rebuild
scope    Sep 7 .. Oct 2       slot-scope       done
build    Oct 5 .. Jan 8       slot-build       after slot-scope
pilot    Jan 11 .. Feb 5      slot-pilot       after slot-build
rollout  Feb 15               slot-engine      "New slot engine everywhere"  after slot-pilot

# Cheaper last mile
## Electric vans
wait     Sep 1 .. ~Jan 29     van-delivery     "Vans from the maker"  by Arrival
build    Nov 2 .. Dec 18      chargers         "Depot chargers"
pilot    Feb 1 .. Mar 26      van-pilot        after van-delivery chargers
rollout  Apr 12?              vans-live        "Vans in every depot"  after van-pilot

## Route batching
build    Feb 22 .. Apr 9      batch-build      after slot-engine data:demand-forecast
pilot    Apr 12 .. May 7      batch-pilot      after batch-build
rollout  May 24               batch-rollout    after batch-pilot
`;

export const SAMPLE_PLATFORM = `plan "Platform roadmap"
range Aug 2026 .. Jul 2027
today 2026-11-27
year starts Feb
brand name "Example Inc."

process "Build → Wait → Live"
phase build  "Build"          blue    solid    required
phase wait   "External wait"  indigo  hatched  optional anywhere
phase live   "Live"           green   milestone required

# Foundations
## Shared identity
build    Sep 14 .. Dec 4      identity-build
wait     Nov 16 .. Dec 11     security-review  "Security review"  by InfoSec
live     Dec 15               shared-identity  "Shared identity live"  after identity-build security-review

## Event streaming
build    Oct 5 .. Jan 29      streams-build
live     Feb 8                streams-live     "Event streams live"  after streams-build

# Spend less on infrastructure
## Leave the old data centre
build    Aug 3 .. Oct 30      dc-move-1        "Move stores and orders"  done
build    Nov 2 .. Mar 26      dc-move-2        "Move everything else"    after dc-move-1
live     Apr 6                dc-closed        "Old data centre closed"  after dc-move-2  fixed
`;

export const SAMPLE_DATA = `plan "Data and pricing roadmap"
range Aug 2026 .. Jul 2027
today 2026-11-27
year starts Feb
brand name "Example Inc."

process "Explore → Build → Live"
phase explore  "Explore"  blue    dashed   optional
phase build    "Build"    blue    solid    required
phase live     "Live"     green   milestone required

# Fair prices
## Price checker
build    Aug 17 .. Sep 25     price-build      done
live     Oct 6                price-live       "Price checker live"  after price-build  done

# Better guesses
## Substitution model
explore  Sep 7 .. Oct 16      sub-explore      done
build    Oct 19 .. Dec 11     sub-build        after sub-explore
live     Dec 18               sub-model        "Substitution model live"  after sub-build

## Demand forecast
explore  Nov 2 .. Nov 27      forecast-explore
build    Nov 30 .. Feb 5      forecast-build   after forecast-explore
live     Feb 15               demand-forecast  "Forecast in every store"  after forecast-build

## Offer targeting
build    Apr 5 .. May 14      offer-build      after shop:loyalty-build
live     May 24               offer-model      "Offer model live"  after offer-build

# Undecided
## Dynamic delivery fees  maybe Mar .. Jun 2027
`;

export const SAMPLE_SPACE = `space "Example Inc. company roadmap"
today 2026-11-27
year starts Feb
range Aug 2026 .. Jul 2027

team shop      shop.roadmap      "Shopping"
team delivery  delivery.roadmap  "Delivery"
team platform  platform.roadmap  "Platform"
team data      data.roadmap      "Data and pricing"
`;

/** The example company: file name → text. */
export const SAMPLE_COMPANY: Record<string, string> = {
  'company.planspace': SAMPLE_SPACE,
  'shop.roadmap': SAMPLE_PLAN,
  'delivery.roadmap': SAMPLE_DELIVERY,
  'platform.roadmap': SAMPLE_PLATFORM,
  'data.roadmap': SAMPLE_DATA,
};
