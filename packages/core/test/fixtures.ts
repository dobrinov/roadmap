/**
 * Test data: the original payments example. Tests check exact lines and ids in it,
 * so it stays fixed while the example shown in the app can change.
 */

export const SAMPLE_PLAN = `plan "Payments"
range Aug 2026 .. Jun 2027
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

## NZ launch
build  Jan 13 .. Feb 26   nz-build       after region-ga
wait   Jan 18 .. Feb 19   nz-licence     "NZ payments licence"  by RBNZ
ga     Mar 15             nz-ga          after nz-build nz-licence platform:nz-region

# Ledger and payouts
## Ledger v2
build  Aug 3 .. Sep 11    ledger-build   done
beta   Sep 14 .. Sep 25   ledger-beta    after ledger-build  done
ga     Oct 13             ledger-ga      after ledger-beta  done

## Instant payouts
build  Aug 17 .. Sep 18   payouts-build  done
ga     Oct 5              payouts-ga     after payouts-build  done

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

## Card spend sync to accounting
build  Oct 19 .. Dec 11   sync-build     after ledger-ga
beta   Dec 14 .. Jan 15   sync-beta      after sync-build data:merchant-enrichment
ga     Feb 3              sync-ga        after sync-beta

# Self-serve supplier payments
## Bulk beneficiary import
spike  Nov 25 .. Dec 3    bulk-import
build  Dec 7 .. Jan 29    bulk-build     after bulk-import

## Vendor portal  blocked "Legal hasn't signed off the vendor terms"
spike  Dec 10 .. Dec 22   vendor-portal
build  Jan 11 .. Feb 26   portal-build   after vendor-portal platform:sso-live

## Payment runs
build  Nov 2 .. Jan 22    runs-build     after ledger-ga
beta   Feb 1 .. Mar 5     runs-beta      after runs-build bulk-build
ga     Mar 22             runs-ga        after runs-beta portal-build region-ga data:payee-checks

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

## NZ data residency
build  Dec 14 .. Feb 12    nz-residency     after au-region
live   Feb 22              nz-region        "NZ region live"     after nz-residency

# Faster, cheaper infrastructure
## Event bus migration
build  Oct 1 .. ~Apr 30    events-migrate   "Migrate services"
live   May 4?              old-bus-off      "Old bus off"        after events-migrate

## Observability
discovery  Sep 7 .. Oct 2  obs-discovery    done
build  Oct 5 .. Jan 29     obs-build        after obs-discovery
live   Feb 8               obs-live         "Tracing everywhere"  after obs-build

# Identity
## Single sign-on
build  Oct 5 .. Dec 18     sso-build
live   Jan 6               sso-live         "SSO live"           after sso-build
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

## Live notifications
build    May 3 .. Jun 4      push-build       after platform:events-migrate
release  Jun 14              push-release     after push-build

# Pay suppliers from your phone
## Payment runs on mobile
design   Jan 11 .. Feb 5     mobile-runs-design
build    Feb 8 .. Mar 19     mobile-runs-build    after mobile-runs-design payments:runs-build platform:sso-live
release  Mar 29              mobile-runs-release  after mobile-runs-build payments:runs-ga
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
build      Feb 15 .. Mar 26   fraud-build      after fraud-discovery merchant-enrichment
live       Mar 31             fraud-live       after fraud-build

## Payee checks
build      Dec 1 .. Feb 19    payee-build
live       Mar 1              payee-checks     "Payee checks live"  after payee-build

# Better data for every team
## Merchant enrichment
discovery  Sep 14 .. Oct 9    enrich-discovery  done
build      Oct 12 .. Dec 4    enrich-build      after enrich-discovery
live       Dec 7              merchant-enrichment  "Merchant enrichment live"  after enrich-build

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

/** The payments company: file name → text. */
export const SAMPLE_COMPANY: Record<string, string> = {
  'company.planspace': SAMPLE_SPACE,
  'payments-h2.plan': SAMPLE_PLAN,
  'platform.plan': SAMPLE_PLATFORM,
  'mobile.plan': SAMPLE_MOBILE,
  'data.plan': SAMPLE_DATA,
};
