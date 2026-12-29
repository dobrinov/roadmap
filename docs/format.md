# The `.roadmap` file format

A plan is a plain-text file. One line per piece of work, so every change is a one-line diff
that you can review, revert, keep in git or send to someone.

Plans used to be saved as `.plan`, and before that `.gantt` (company views as `.ganttspace`). The app still opens those files; new ones are saved as `.roadmap`, and company views as `.planspace`.

```plan
plan "Payments"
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
| `lanes auto` · `lanes one` · `lanes split` | How initiatives lay out their phases. `auto` (the default) uses one line and adds lanes only where phases overlap; `one` keeps everything on one line; `split` gives each phase its own lane. One initiative can differ: `## NZ launch  lanes split`. A number keeps that many lines even while some are empty, for lines added by hand: `## NZ launch  lanes 3`, or with a layout, `lanes one 3`. |
| `year starts Apr` | The month the financial year starts in. The Q view counts quarters from it (Q1 FY27 = Apr–Jun 2026). Without it, quarters follow the calendar year. Also allowed in a `.planspace`. |
| `brand name "Acme"` · `brand logo "acme.svg"` · `brand accent #4F46E5` · `brand font "Inter"` | Branding used in the app, exports and presentations. The logo path is relative to the plan file. Light or dark is an app setting (Customise › App), not part of the plan. |
| `rule buffer 2w before ga` | A check: warn when a `ga` item has less than two weeks of buffer after what precedes it. The buffer counts from the day it ends: a gate on May 11 and a launch on May 25 have 14 days, two weeks. |
| `process "Name"` | The name of the process the phases come from. |
| `phase <id> "<Name>" <colour> <style> <required\|optional> [anywhere]` | Defines a phase. Styles: `solid`, `dashed`, `hatched`, `milestone`. Colours: `blue sky cyan navy teal emerald green sage indigo violet purple slate steel` or `#RRGGBB`. Red, amber, orange and pink are kept for problems (late, blocked, at risk), so a phase that asks for one (or a `#RRGGBB` in the pink, red, orange or yellow range) is drawn in a calm colour instead (indigo, teal or purple). `required` phases are checked; `optional` ones may be skipped; `anywhere` phases (such as external waits) can happen at any point. |

Without any `phase` lines, the default Spike → Build → Beta → GA process is used.

## Visions, initiatives and items

An initiative can carry a planned timeframe at the end of its heading, written as a range:

```
## Gift cards  Apr .. Jun 2027
```

With no phases yet it shows as one plain bar; once phases are added, the timeframe stays as a faint track behind them, and the plan warns when a phase runs outside it. (A title that just ends in a month is not read as a timeframe; it needs the `..`.)

An initiative can be flagged as blocked, with a reason, at the end of its heading:

```
## Vendor portal  blocked "Legal hasn't signed off the vendor terms"
```

If nothing can be done about it for now, snooze it: `## Vendor portal  blocked "Legal"  snoozed until Jan 12 "They reply after the holidays"`. The chart still shows it blocked, but Plan health stops counting it until that day. A snooze on a heading quiets the initiative's own problems (blocked, outside its timeframe); a phase's problems are snoozed on the phase's line.

Its open work is filled red. Everything that waits on it (all the way down, across teams in the company view) keeps its own colour with a red dashed outline, so you can tell the blocked work from what it holds up. The plan reports it as an issue until the flag is removed. The reason is in quotes, and `blocked ""` flags it without one; a title that just ends in the word, like `## Payments blocked`, is only a title.

An initiative that never has one of the required phases (a calendar date, a control, a programme of other work) says so at the end of its heading, so the plan doesn't keep noting that it's missing:

```
## Quarterly regulator report  no ga
## Card controls  no beta ga
```

A goal or an initiative can have a short description, on a `>` line right under its heading (several `>` lines are read as one description):

```
# Cards that work everywhere
> Customers can pay with their card wherever they shop.
## Spend cards in mobile wallets
> Add cards to Apple Pay and Google Pay straight from the app.
```

Hover a goal's or an initiative's name on the chart to read it; write or change it in the side panel (click the name).

An initiative can also say what it means for customers, and whether they may see it at all, on lines under its heading:

```
## Instant payouts
> Payouts in minutes on any day, built on the new ledger.
public "Get paid out in minutes, any day of the week."
## Fraud rules v2
> Rules retrained on each merchant's chargebacks.
internal
```

- `public "…"` is the description for customers, in their words. The **External** view and customer presentations show it instead of the `>` description. An initiative without one is left out there, and the person editing the plan is asked to write one.
- `internal` keeps an initiative from customers altogether. Undecided (`maybe`) initiatives are never shown to customers either.

In the app, write both in the side panel ("For customers" and "Internal only").

### Who's looking: Weeks, Months, High level, External

The switch at the top of the plan sets how much detail it shows:

- **Weeks**: every phase on its own row, by week. For the team building it.
- **Months**: one line per initiative, by month. For the wider R&D department.
- **High level**: Shipped, Coming soon and Later, one card per initiative with its description, team, date and anything at risk, plus the launches and release freezes ahead. For leadership. A slider sets how far back Shipped and how far ahead Coming soon look, from 2 weeks to a year; it starts at a month and is remembered per plan.
- **External**: the same three columns for customers: only initiatives with a `public` description, by month, with nothing internal, undecided, at risk or frozen. Coming soon is a promise, so it needs an agreed (`fixed`) date for the initiative's last launch, its general availability, in the next three months, with nothing blocking it or the work it waits on. Everything else shows under Later, without a date. Share › Export saves it as one HTML page that carries nothing else from the plan.

Share › Present asks who's in the room (the team, R&D, leadership or customers) and picks the slides to match.

- `# Title` starts a **vision**, a long-term goal.
- `# Title  archived` is a goal whose work is all done and put away. It stays in the file and the log, but leaves the chart (Show done brings it back) and the weekly report's areas. The app asks to archive a goal when its last phase is marked done.
- `## Title` starts an **initiative**, a way of reaching the vision. Initiatives can overlap in time.
- `## Title maybe Jan .. Mar` is an **undecided** initiative with a rough window. Use `## Title maybe` when there's no date at all.
- Every other line is an **item**:

```
<phase> <dates> [id] ["label"] [by <who>] [lane <n>] [after <id> …] [done] [fixed] [accepted "<reason>"] [snoozed until <day> "<reason>"]
```

The `"label"` is optional. Without one, a phase shows its type (`Build`, `Beta`, …), which is usually all you need.
A label that only repeats its initiative's name is treated as no label.

### Dates

| Write | Means |
|---|---|
| `Nov 9` | One day, or the date of a milestone (a milestone takes one date; given a range, it keeps the first day and the plan warns) |
| `Nov 9 .. Dec 7` | From–to, both days included |
| `Nov 9 +4w` | A duration: `d` days, `w` weeks, `m` months (30 days) |
| `Nov 9 .. ~Dec 7` | A soft end: the bar fades out |
| `Dec 19 +6w..8w` | Usually takes 6 to 8 weeks, and could be sooner (an approval, a review). Until 6 weeks the bar is pale and dashed: it could end any day; from 6 to 8 weeks, the usual window, it is solid. Work that waits on it and starts before 6 weeks is **at risk**: it holds only if it's quicker than usual (an amber outline, and at risk in the weekly report). Work that starts inside the window is to watch; only work that starts before it even begins is an error. `Dec 19 .. Jan 30 ~Feb 13` says the same with dates |
| `Mar 1?` | Tentative |
| `Jan 2027`, `Jan .. Mar` | Whole months |
| `2026-11-09` | ISO dates also work |

A date without a year falls inside `range`: the first time that date comes round in it. Without a `range`, it falls
in the twelve months from three months before today to nine months after, so in December `Jul 30` means next July.
The end of `Nov 9 .. Feb 2` follows its start (here into the new year), and in `Nov .. Dec 2027` the start takes
the end's year. Write `Jan 12 2028` only when it's ambiguous; the app writes the year itself whenever a date needs one,
and changing the range in Customise › Timeline writes years into any line that would otherwise move.
The plan warns when work falls outside the range, when an end comes before its start, and when work marked
`done` hasn't started yet, since each usually means a date is in the wrong year.

### Flags

| Flag | Meaning |
|---|---|
| `after a b` | Waits on items `a` and `b`. Draws dependency lines; when they slip, this item moves with them. `after platform:au-region` waits on another team's plan (see [Company view](#company-view-planspace)). |
| `by Apple` | Who an external wait depends on, or (`by "Wallets team"`) which other team does a phase. |
| `lane 2` | Which line of its initiative the phase is drawn on (1 = top). Set by dragging a bar up or down; other phases fit around it. |
| `done` | Finished. Shown greyed out; once every item of an initiative is `done`, the initiative is hidden unless you turn on **✓ N done** (D). Late items that aren't `done` are flagged. |
| `fixed` | A **date agreed by all stakeholders**, drawn as a solid diamond. Everything else is a goal that may move (a dashed diamond). Agreed dates never move automatically, and Claude won't move them unless you explicitly ask; if a slip runs into one, however far up the chain, the plan warns "Agreed date at risk" and names what causes it, and the diamond turns amber (red when it waits on blocked work). |
| `when ready` | In place of a milestone's date: it **happens when what it waits on is ready**, e.g. `ga  when ready  becs-ga  after becs-beta`. Its day is worked out each time the plan is read: the day its `after` work ends (plus any `rule buffer` for its phase), moved past a release freeze that stops it, and never before today while it's open. So it moves by itself when that work moves, and is drawn teal. It needs `after`, and can't also be `fixed`. Dragging it gives it a date again; in the details panel, "When ready" switches it back. |
| `accepted "Legal agreed to one week"` | You've looked at this item's buffer, dependency or freeze warning and accept it. The warning stays in Plan health, greyed out with your reason, but no longer counts as a problem and stays off the Risks slide. Take the flag out to bring it back. |
| `snoozed until Jan 12 "Waiting on legal"` | You can't do anything about this item's problems yet (late, still open, dependency, buffer or freeze). They stay in Plan health, greyed out with your reason, and don't count until that day; from then they count again and still show why they were snoozed. Use **Snooze** on a problem in Plan health to write it. The day and the reason are both required. |

### Release freezes

A `freeze` line marks days when nothing is released, such as a holiday code freeze or a partner's blackout:

```
freeze "Holiday freeze"  Dec 18 .. Jan 4      ← before the first goal: for the whole plan

# Grow the weekly shop
freeze "Partner blackout"  Mar 22 .. Apr 2    ← under a goal: for that goal only
```

On the chart a freeze is a faint dashed band with its name inside, behind the work. One for the whole plan runs
the full height of the chart; one for a goal covers only that goal's rows.

A freeze **stops** launches (your milestone phases) unless it says otherwise. To choose, list the phases after the
dates:

```
freeze "Holiday freeze"  Dec 18 .. Jan 4  stops beta launch   ← no betas or launches
freeze "Company offsite"  Mar 9 .. Mar 13  stops all          ← nothing at all
freeze "Peak season"  Nov 20 .. Dec 1  stops none             ← shown, never flagged
```

Work of a kind it stops that overlaps the freeze is flagged: a launch inside it gets an amber ring, a bar that runs
into it an amber outline, and each gets a warning in Plan health with a button to move it to the day after. Other
work carries on through it. Add `accepted "reason"` to a line when it's an approved exception.

In the app, add and change freezes in **Customise › Timeline**: name, dates, what each one covers and the phases it
stops. Click a freeze's name on the chart to open it there.

### Questions

Something not yet clear about a phase or a launch is written on a `question` line, just under it. Once there's an answer, it goes on the same line, and the question is resolved:

```
ga  Mar 1?  cards-ga  after cards-beta
  question cards-ga "Which markets launch first?"
  question cards-ga "Does Apple review it again?"  answer "No, one review covers every market"
```

The question names its item's id, so it stays with it wherever the line ends up (the app gives the item an id when you add its first question). On the chart, work with open questions has a small **?** on its corner. Click it to see the questions on its card: **Add a question**, **Answer** one (that resolves it, and the answer stays with it), **Reopen** an answered one, or remove it. Moving or deleting a phase in the app takes the questions written under it along.

### Logged date changes

When a phase's dates change in the app (dragged, ±1w, or Claude moved it), you're asked whether to log the changes. Each change can have its own reason and be marked a re-scope; both are optional, and you can add or change them later in the Log (**Add why**, or the pencil). A logged change is a `note moved` line in the work log, with the other notes, so a re-plan can be explained to stakeholders. In the Log it's a **Date change**, with who logged it:

```
note moved  on Nov 28 2026  by maya  about push-provisioning as "Push provisioning"  phase push-build named "Push provisioning Build"  from Nov 30 2026 .. Dec 18 2026  to Dec 7 2026 .. ~Jan 4 2027  "Apple asked for more screenshots"
note moved  on Dec 3 2026  phase beta  from Jan 4 2027 .. Jan 29 2027  to Jan 4 2027 .. Jan 15 2027  rescope  "Dropped Wear OS"
```

| Part | Meaning |
|---|---|
| `on <day>` | The day it was logged. |
| `by <id>` | Who logged it. |
| `about <id> as "…"` | The initiative it was in, and its name then. |
| `phase <id> named "…"` | The phase that moved, and its name when it was logged, so renaming it later doesn't rewrite the log. The log then shows "Old name (now New name)". |
| `from <dates>  to <dates>` | Where it was, and where it moved to. |
| `rescope` | The work itself changed (a scope cut or addition). The change is shown as a re-scope, never as good news. |
| `"…"` | Why it moved. |

Older plans kept these as `moved <id> <from> to <to> on <day>` lines under their own `// Log of date changes` header. They're still read, and the next time a change is logged they're moved into the work log as `note moved` lines.

Dates keep their `~` (soft end) and `?` (tentative). A change is described by both ends: "1 week later", "Same start, ends 3 days earlier", "Starts 1 week later, ends 3 days later". Only a later end shows as a slip (red), and only a phase that moved earlier without getting shorter shows as good news (green).

Logging the same phase again on the same day updates that day's line instead of adding one, so it reads from where the phase was first to where it is now. On another day, a new line is added. You aren't asked about a phase you made in this session while you're still setting its dates, or about going back to an earlier version in History. **History › Date log** lists the changes grouped by the day they were logged, with their reasons: copy a single change, or a whole day as text or a picture, and remove any you don't want in the log (that deletes the line). Presentations can include the changes logged in their window on a "Dates that moved" slide.

Comments start with `//`.

## The team, the work log and weekly updates

The Team, Log and Update pages write these lines. They travel with the plan like everything else.

```plan
person chris  "Chris Bell"  title "VP Operations"
person maya   "Maya Rossi"  title "Engineering lead"  photo "photos/maya.jpg"

# Every slot on time
## Slot engine rebuild
lead "maya"
build  Oct 5 .. Jan 22  slot-build

// Work log. Delete a line to take it out.
note delivered  on Dec 2 2026  by maya   about slot-engine-rebuild as "Slot engine rebuild"  "Capacity model live in the pilot stores"
note problem    on Dec 2 2026  by chris  about electric-vans as "Electric vans"  "Vans arrive late Feb"  need "Approval to lease two vans"  doing "Asked two other suppliers for quotes"
note risk       on Dec 3 2026  about slot-engine-rebuild as "Slot engine rebuild"  "Load tests may not finish before the freeze"  context "The test rig is shared with the web team until Dec 14."  source "https://example.slack.com/archives/C1/p1" "#slots thread"
note happened   on Dec 1 2026  topic "Operations"  "Release freeze confirmed"
note problem    on Nov 30 2026  topic "Incidents"  "Booking page down 40 minutes"  resolved
posted  on Dec 4 2026  "Slot engine slips two weeks"  status slot-engine-rebuild watch  status electric-vans at-risk
```

| Line | Meaning |
|---|---|
| `person <id> "Name"` | Someone on the project. `title "…"` is their job title (free text) and `photo "…"` an image next to the plan or a URL. The order of these lines is the order on the Team page and the team slide. The id is what `by` and `lead` refer to. Older plans may also have `role "…"` and `update` on these lines, and `role "Name"` lines: they're no longer used, and go the next time the team is changed. |
| `lead "<person id>"` | Under a goal's heading (above its first initiative): who leads the whole goal. Under an initiative's heading: who leads that initiative. |
| `note <kind> on <date> …` | The work log. Kinds: `delivered`, `problem`, `risk` (might go wrong but hasn't yet), `waiting` (in someone else's hands: an approval, a partner's answer), `unclear` (not decided or understood yet, and it could affect the plan), `happened`, `decided`. `by` is who logged it; `about <initiative id> as "Title"` ties it to an initiative (the title as it was, so a rename still reads), `goal <goal id> as "Title"` to a whole goal, or `topic "…"` for something not on the roadmap. Then the text in quotes. A problem, risk, waiting or unclear note can say `need "…"` (what leaders are asked for: the weekly report shows it under Needs your help; without it, it's just so they know) and `doing "…"` (what we're doing about it) and `resolved` once it's sorted. Any note can carry `context "…"` (background for someone who wants to know more) and one or more `source "url" "label"` (the Slack thread, pull request or document it came from). |
| `inreport` / `logonly` on a `note` line | Whether it goes in the weekly report: `inreport` puts it in, `logonly` keeps it in the log only. Without either, the report decides (see below). |
| `review week <monday> "Headline" summary "…" status <initiative id> <on-track\|watch\|at-risk\|done> "What leaders should hear" … area <goal id> <status> "Why" … suggest <goal id> <status> "Why" … release <launch id> <status> "Why" … need <ref> "…" [to "Who"] [by "When"] … kind <ref> <kind> … say <ref> "…" drop <ref> keep <ref> add <kind> <initiative or goal id \| topic \| -> "…"` | A week's review before it's posted: the headline and summary; each area's (goal's) light and, when it's watch or at risk, why (a confidence after the status, from older files, is ignored); each initiative's light as the person chose it with a line for leaders, and how the report is curated from the log: `say` puts a line (or a group of date changes, by its reason) in other words, `drop` leaves it out, `keep` puts it in, `add` adds a line that isn't in the log, under an initiative, an area, a one-word topic of its own (`Support`) or `-` for Other. `need` says what leaders are asked for on a line (`""` for no ask, even when the log has one), `to` who and `by` when; `kind` tells a line as another kind than the log's (a problem that is really `waiting` on a partner). A `<ref>` names a line of the report (`r` and a short hash of it). The log itself is never changed by the review. Saving the review again replaces it. |
| `posted on <date> week <monday> [until <sunday>] "Headline" summary "…" status <initiative id> <status> "…" … launch <id> <yyyy-mm-dd> …` | A posted weekly report: the day, the week it reports on (and its last day, `until`, when it covers more than one week), the review it carries, and every open launch's date that day, so the next report can say what moved since. Only a posted report can be downloaded, copied for Slack or shared by link. Posting replaces the `review` line; Edit turns it back into one. Older plans say `ready on …` or `sent on …`, read the same; lines without `week` count for the week before. |

`note`, `review` and `posted` lines (date changes included) live at the end of the file, in the work log.

**The weekly report is for leaders.** The log is the raw record of what happened; the report is curated from it, short and easy to read. It opens on a tile per **area** (goal): its traffic light, what it was in the last posted report when it has changed since ("↓ was on track"), and why. Click a tile for the area's week. Then **Risks, blockers and help needed**: open problems and risks, new this week first, with what would help (`need`). Then the **Release schedule**: every open launch of an initiative that isn't `internal` whose date changed since the last posted report, or that isn't on track, with why; the rest in one line; then the work launches wait on that moved, one line for each reason. The rest stays in the log and is counted ("12 more things in the log"). A week's report is a **draft** until it is **posted**, and it can only be posted once someone has **reviewed** every area: the app suggests a light (from its initiatives) and why; the person confirms each, and for watch or at risk must say why and what would bring it back. While reviewing they also curate the lines (put them in other words, leave them out, add ones the log doesn't have) and can set each initiative's light, which the releases show. Posting records it all, with every open launch's date, and lets it be downloaded, copied for Slack or shared by link. Each area's light over the weeks comes from the posted reports. Dates and releases are as of when it was posted; while the next week is under way, as of today. **Skipping a week:** the latest report runs from the day after the last posted report to the end of the last full week, so a week with no report of its own goes into the next one, with everything logged in both (up to four weeks in one report). Posting it records its last day with `until`.

**A launch for more than one area.** `also <goal id>…` on a phase line counts it toward other goals too: `ga  Feb 1  cc-ga  "APAC"  after apac-ga  also apac` stays under Cards but shows in APAC's area, and makes APAC's suggested light no better than that launch's. An id that isn't a goal's gets a warning.

**Linked words.** Any words of a line, a reason or what's needed can link to a discussion or a document: `[liability for returned debits](https://…)`, as many as a line needs. The app shows them as links, Slack gets Slack links, and the picture shows the words. When writing, select words and paste an address to link them. A note's `context` is the summary; its `source`s are listed under it.

**Lights mean urgency.** Red: a launch will slip, or leaders need to act now. Amber: a risk with a plan and a date we will know by. Green: on track, nothing needed from leaders. Keep red for what is urgent, so it still means something. In the review, `area` confirms an area; `suggest` is an agent's (Claude's) proposal for one, shown as a suggestion until someone confirms it; `release` gives one launch its own light and words, whatever its initiative's (Company cards UK/CA on track while its APAC launch waits); `need` says what leaders are asked for on a line. Launches with the same light, date change and words read as one row, and an area with a reason and nothing delivered says just the reason.

 Weekly reports (Log › Reports) are for whole weeks, Monday to Sunday: a week gets its report once it's over, and that's the one shown until the next week ends. Each shows each goal with a traffic light, from its initiatives' status and open problems and risks (hover the light for why), and under it the week's notes by initiative, with "Other" for notes about the whole goal and topics off the roadmap last; problems and risks stay in it until they're `resolved`. The weekly update is built from a week's notes, the date changes logged that week and the milestones marked done that fell in it; its draft stays on the computer it's written on until it's marked as sent. A plan can still have phases called `note`, `person` or `role`: those lines have dates after the word, so they're read as phases.

## What the app checks

- **Late:** an item past its end that isn't `done`, whether or not anything waits on it. It's a warning, drawn amber with how many days late it is; mark it done or give it more time.
- **Dependency clash:** an item starts before something it waits on has finished. A milestone may be on the day the bar before it ends (a gate the day a build finishes). If what it waits on is marked `done` but its dates still overlap, that's a warning: change its dates to when it really finished.
- **Agreed date at risk:** a `fixed` date that the work before it can no longer meet, followed along the whole chain of `after` links.
- **Dependency loops:** items that wait on each other in a circle, shown as `A → B → A`.
- **Rules:** for example, buffers before launches.
- **Release freezes:** work that isn't `done`, of a kind a `freeze` stops (launches by default), that overlaps a freeze for its goal or for the whole plan.
- **Required phases:** notes when an open initiative skips a required phase (not for finished ones, or for phases its heading says it has `no` of).
- **Syntax:** unknown phases, bad dates, unknown ids, a date range on a milestone.

Plan health lists the most serious first: agreed dates at risk, then other problems with the most days late first, then things worth a look, then notes. Accepted warnings come last, greyed out.

## Company view (`.planspace`)

A `.planspace` file combines several team plans into one company roadmap. It only lists the plans; each team keeps editing its own `.roadmap` file.

```
space "Company roadmap"
today 2026-11-27                      // optional, like in a plan
range Aug 2026 .. Jun 2027            // optional
brand name "Acme"                     // optional, like in a plan
rule buffer 2w before ga              // optional: a rule for every team
freeze "Holiday freeze" Dec 18 .. Jan 4   // optional: a release freeze for every team

team payments  payments-h2.roadmap  "Payments"
team platform  ../platform/platform.roadmap
```

`team <id> <path> ["Name"]`: the path is relative to the `.planspace` file; the name defaults to the plan's title.

**Today.** The company view has one "today": the `.planspace` file's `today` line, else the first plan's that has one. When a plan's `today` says otherwise, the company view warns, and its Today line and lateness follow the `.planspace` (or that first plan).

**Rules.** Each team's `rule` lines apply to that team's work in the company view, and a `rule` in the `.planspace` applies to every team (when both ask for a buffer before the same phase, the longer one counts). A buffer before one team's launch counts the other teams' work it waits on through `after <team>:<id>`. In the exported plan text they're written `rule buffer 14d before ga for growth`.

**Release freezes.** A `freeze` in the `.planspace` is for every team, and so is one that every team's plan has with the same name and dates. A freeze for one team's whole plan covers only that team's goals, and a goal's freeze covers only that goal.

**Links between teams.** In a team's plan, `after <team>:<id>` waits on something in another team's plan. `<id>` is an item id, or an initiative's id (its `##` title in lower-case with dashes, e.g. `virtual-cards`), which means "when that initiative's last item ends":

```
build  Nov 15 .. Jan 10  wallet-build  after payments:apple-pay
discovery Jan 4 +6w      fraud         after payments:virtual-cards
```

A plan opened on its own ignores these links. The company view resolves them, draws them, and flags clashes between teams, such as one team starting before another team's work it depends on is done. A clash is shown to both teams: on the work that waits, and on the work it waits on ("UK licence Ready puts UK public launch event (Growth) at risk"). It counts once.

In the company view each plan's goals are grouped under a heading with the plan's name (its `Name`, else its title), in the order the plans are listed. Fold a heading to see that plan as one row, or click **Open** on it to open the plan. The headings also appear in exports and presentations (in the exported plan text they're `section "Payments"` lines; a goal slide names its plan instead). Each initiative is one bar coloured by the worst health of its work (green on track, amber to watch, red at risk), with its launches on it. Press **W** for every initiative's phases and **Q** for one row per team. Click a bar for details, to comment, or to open the team's plan. Edits made there are saved to that team's file. **Collapse all** folds the plans' headings too; **Expand all** keeps any heading you folded yourself (click it again to open those as well).

Every team's logged date changes are in the company view too, each named with its team: **Teams › Date log**, and the "Dates that moved" slide of a company presentation. Removing one there takes its line out of that team's plan.

See [examples/company.planspace](../examples/company.planspace).
