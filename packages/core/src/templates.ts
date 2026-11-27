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

export const SAMPLE_PLAN = `plan "Payments roadmap — H2"
range Aug 2026 .. Mar 2027
today 2026-11-27
brand name "Payments"
rule buffer 2w before ga

process "Spike → Build → Beta → GA"
phase spike     "Spike"          violet  dashed optional
phase build     "Build"          blue    solid required
phase wait      "External wait"  red     hatched optional anywhere
phase beta      "Beta"           amber   solid optional
phase ga        "GA"             green   milestone required

# Payments platform for AU/NZ
## AU/NZ region
build  Aug 12 .. Sep 5    region-build  done
wait   Oct 5 .. Nov 2     au-entity     "AU entity platform account"
beta   Nov 9 .. Jan 10    region-beta   after region-build au-entity
ga     Jan 12             region-ga     after region-beta npp-approval platform:au-region  fixed

## Direct debit AU · BECS
spike  Aug 18 .. Sep 5    dd-spike       done
wait   Oct 1 .. Oct 24    becs-approval  "BECS approval"  after dd-spike  done
build  Nov 9 +4w          becs           after becs-approval

## Direct debit AU · NPP
build  Nov 9 +4w          npp
wait   Dec 8 .. Dec 22    npp-approval   "NPP approval"   after npp

# Cards that work everywhere
## Virtual cards
beta   Sep 21 .. Dec 18   vc-beta
ga     Dec 22             vc-ga          after vc-beta  fixed

## Spend cards in mobile wallets
spike  Oct 20 .. Nov 15   push-prov      "Push provisioning"
wait   Nov 18 .. Dec 15   google-wallet  "Google Wallet approval"  by Google  after push-prov
wait   Nov 18 .. Dec 15   apple-pay      "Apple Pay approval"      by Apple   after push-prov
beta   Dec 28 .. ~Feb 26  cards-beta     after apple-pay google-wallet
ga     Mar 1?             cards-ga       after cards-beta

# Self-serve supplier payments
## Bulk beneficiary import
spike  Nov 25 .. Dec 3    bulk-import

## Vendor portal
spike  Dec 10 .. Dec 22   vendor-portal

# Undecided
## Merchant spend controls    maybe Jan .. Mar
## Multi-currency wallets     maybe Feb .. Mar
## Open banking payouts (UK)  maybe
`;

export const SAMPLE_PLATFORM = `plan "Platform roadmap"
range Aug 2026 .. Jun 2027
today 2026-11-27
brand name "Platform"

process "Build → Wait → Live"
phase discovery "Discovery"      teal    dashed optional
phase build     "Build"          blue    solid required
phase wait      "External wait"  red     hatched optional anywhere
phase live      "Live"           green   milestone required

# Run where our customers are
## AU data residency
build  Aug 1 .. Oct 15     residency-build  done
wait   Oct 16 .. Nov 20    entity-account   "AU entity account"  by AWS
live   Dec 12              au-region        "AU region live"     after entity-account

# Faster, cheaper infrastructure
## Event bus migration
build  Oct 1 .. ~Apr 30    events-migrate   "Migrate services"
live   May 4?              old-bus-off      "Old bus off"        after events-migrate
`;

export const SAMPLE_MOBILE = `plan "Mobile roadmap"
range Aug 2026 .. Jun 2027
today 2026-11-27
brand name "Mobile"

process "Design → Build → Beta → Release"
phase design    "Design"   pink    solid optional
phase build     "Build"    blue    solid required
phase beta      "Beta"     amber   solid optional
phase release   "Release"  green   milestone required

# A calmer, faster app
## App redesign
design   Aug 1 .. Sep 15     redesign-design  done
build    Sep 16 .. Nov 15    redesign-build   done
beta     Nov 16 .. Dec 14    redesign-beta
release  Dec 15              redesign-release  fixed

## Add cards to wallets from the app
build    Nov 15 .. Jan 10    wallet-build     after payments:apple-pay
beta     Jan 11 .. Feb 14    wallet-beta
release  Feb 15              wallet-release
`;

export const SAMPLE_DATA = `plan "Data roadmap"
range Aug 2026 .. Jun 2027
today 2026-11-27
brand name "Data"

process "Discovery → Build → Live"
phase discovery "Discovery"  teal    dashed optional
phase build     "Build"      blue    solid required
phase live      "Live"       green   milestone required

# Trust and safety
## Fraud scoring for cards
discovery  Jan 4 .. Feb 12    fraud-discovery  after payments:virtual-cards
build      Feb 15 .. Mar 26   fraud-build
live       Mar 31             fraud-live

# Undecided
## Spend insights v2   maybe Feb .. May
`;

export const SAMPLE_SPACE = `space "Company roadmap"
today 2026-11-27
range Aug 2026 .. Jun 2027

team payments  payments-h2.plan  "Payments"
team platform  platform.plan     "Platform"
team mobile    mobile.plan       "Mobile"
team data      data.plan         "Data"
`;

/** The example company: file name → text. */
export const SAMPLE_COMPANY: Record<string, string> = {
  'company.planspace': SAMPLE_SPACE,
  'payments-h2.plan': SAMPLE_PLAN,
  'platform.plan': SAMPLE_PLATFORM,
  'mobile.plan': SAMPLE_MOBILE,
  'data.plan': SAMPLE_DATA,
};
