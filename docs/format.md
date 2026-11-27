# The `.plan` file format

A plan is a plain-text file. One line per piece of work, so every change is a one-line diff
that you can review, revert, keep in git or send to someone.

Plans used to be saved as `.gantt` (and company views as `.ganttspace`). The app still opens those files; new ones are saved as `.plan` and `.planspace`.

```plan
plan "Payments roadmap — H2"
range Aug 2026 .. Mar 2027
brand name "Payments"
rule buffer 2w before ga

process "Spike → Build → Beta → GA"
phase spike  "Spike"          violet  dashed    optional
phase build  "Build"          blue    solid     required
phase wait   "External wait"  red     hatched   optional anywhere
phase beta   "Beta"           amber   solid     optional
phase ga     "GA"             green   milestone required

# Cards that work everywhere                       ← a vision
## Spend cards in mobile wallets                   ← an initiative
spike  Oct 20 .. Nov 15   push-prov   "Push provisioning"  done
wait   Nov 18 .. Dec 15   apple-pay   "Apple Pay approval"  by Apple  after push-prov
beta   Dec 28 .. ~Feb 26  cards-beta  after apple-pay
ga     Mar 1?             cards-ga    after cards-beta  fixed

# Undecided
## Multi-currency wallets  maybe Feb .. Mar
```

## Header lines

| Line | Meaning |
|---|---|
| `plan "Title"` | The plan's name. Older files start with `gantt "Title"`, which still works. |
| `range Aug 2026 .. Mar 2027` | The months shown. Without it, the range fits the data. |
| `today 2026-11-27` | Pins "today" (useful for reviews and tests). Normally the real date is used. |
| `brand name "Acme"` · `brand logo "acme.svg"` · `brand accent #4F46E5` · `brand font "Inter"` · `brand theme dark` | Branding used in the app, exports and presentations. The logo path is relative to the plan file. |
| `rule buffer 2w before ga` | A check: warn when a `ga` item has less than two weeks of buffer after what precedes it. |
| `process "Name"` | The name of the process the phases come from. |
| `phase <id> "<Name>" <colour> <style> <required\|optional> [anywhere]` | Defines a phase. Styles: `solid`, `dashed`, `hatched`, `milestone`. Colours: `violet blue red amber green teal pink orange indigo slate` or `#RRGGBB`. `required` phases are checked; `optional` ones may be skipped; `anywhere` phases (such as external waits) can happen at any point. |

Without any `phase` lines, the default Spike → Build → Beta → GA process is used.

## Visions, initiatives and items

- `# Title` starts a **vision**, a long-term goal.
- `## Title` starts an **initiative**, a way of reaching the vision. Initiatives can overlap in time.
- `## Title maybe Jan .. Mar` is an **undecided** initiative with a rough window. Use `## Title maybe` when there's no date at all.
- Every other line is an **item**:

```
<phase> <dates> [id] ["label"] [by <who>] [after <id> …] [done] [fixed]
```

### Dates

| Write | Means |
|---|---|
| `Nov 9` | One day, or the date of a milestone |
| `Nov 9 .. Dec 7` | From–to, both days included |
| `Nov 9 +4w` | A duration: `d` days, `w` weeks, `m` months (30 days) |
| `Nov 9 .. ~Dec 7` | A soft end: the bar fades out |
| `Mar 1?` | Tentative |
| `Jan 2027`, `Jan .. Mar` | Whole months |
| `2026-11-09` | ISO dates also work |

Years are inferred from `range` (dates fall in the twelve months starting one month before it).
Write `Jan 12 2028` only when it's ambiguous.

### Flags

| Flag | Meaning |
|---|---|
| `after a b` | Waits on items `a` and `b`. Draws dependency lines; when they slip, this item moves with them. `after platform:au-region` waits on another team's plan (see [Company view](#company-view-planspace)). |
| `by Apple` | Who an external wait depends on. |
| `done` | Finished. Shown greyed out; once every item of an initiative is `done`, the initiative is hidden unless you turn on **✓ N done** (D). Late items that aren't `done` are flagged. |
| `fixed` | An **agreed, committed date**. Everything else is a flexible goal. Fixed dates never move automatically, and Claude won't move them unless you explicitly ask; if a slip runs into one, the plan warns "Committed date at risk". |

Comments start with `//`.

## What the app checks

- **Late:** an item past its end that isn't `done`. It's an error when an external wait is late, or when something that hasn't started yet depends on it.
- **Dependency clash:** an item starts before something it waits on has finished.
- **Rules:** for example, buffers before launches.
- **Required phases:** notes when an initiative skips a required phase.
- **Syntax:** unknown phases, bad dates, unknown ids.

## Company view (`.planspace`)

A `.planspace` file combines several team plans into one company roadmap. It only lists the plans; each team keeps editing its own `.plan` file.

```
space "Company roadmap"
today 2026-11-27                      // optional, like in a plan
range Aug 2026 .. Jun 2027            // optional
brand name "Acme"                     // optional, like in a plan

team payments  payments-h2.plan  "Payments"
team platform  ../platform/platform.plan
```

`team <id> <path> ["Name"]`: the path is relative to the `.planspace` file; the name defaults to the plan's title.

**Links between teams.** In a team's plan, `after <team>:<id>` waits on something in another team's plan. `<id>` is an item id, or an initiative's id (its `##` title in lower-case with dashes, e.g. `virtual-cards`), which means "when that initiative's last item ends":

```
build  Nov 15 .. Jan 10  wallet-build  after payments:apple-pay
discovery Jan 4 +6w      fraud         after payments:virtual-cards
```

A plan opened on its own ignores these links. The company view resolves them, draws them, and flags clashes between teams, such as one team starting before another team's work it depends on is done.

In the company view each team is a row, and each initiative is one bar coloured by health, with its launches on it. Press **W** for every initiative's phases and **Q** for one row per team. Click a bar for details, to comment, or to open the team's plan. Edits made there are saved to that team's file.

See [examples/company.planspace](../examples/company.planspace).
