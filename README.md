<img src="apps/desktop/build/icon.svg" alt="Roadmap logo" width="72" height="72">

# Roadmap

Timelines that live in plain-text files. Comment on the chart, and Claude updates the file.

![A plan in Roadmap: goals and initiatives on the left, their phases and launches on a timeline](docs/screenshots/chart.png)

- **Visions → initiatives → phases.** Each initiative's spike, build, external waits, beta and GA sit on one line.
- **Your process.** Pick Spike → Build → Beta → GA, Discovery → Spike → Ship, and so on, or define your own, with required and optional phases.
- **Agreed dates vs goals.** Mark dates agreed by all stakeholders `fixed` (a solid diamond); everything else is a goal that can move (a dashed one).
- **Start from a sentence.** Describe what you're planning and Claude drafts the plan, with recommended settings already picked. Every one can be changed later in **Customise**.
- **Touch it or say it.** Drag a bar sideways to change its dates (only its own; anything that now clashes is flagged), up or down to put it on another line or into another initiative, or drag its end to make it longer, right-click anywhere in an initiative's row (or double-click an empty part of it) and pick what to add there (a timeline such as Build or Beta, or a milestone; anything that overlaps runs in parallel on its own lane), drag names to reorder goals and initiatives, double-click a name or a bar to rename it, click a bar for its details and quick actions, and edit anything in the side panel. Light and dark follow your system, or choose one for the whole app in Customise › App. Or tell Claude "Apple needs two more weeks" in the bar at the bottom: it shows what would move, and nothing changes until you apply it.
- **Plan health.** Late blockers, dependency clashes and broken rules are flagged. "Find options" asks Claude for two or three ways to fix one, each shown on the chart before you apply it.
- **History.** Every change is a revision, with who made it and why. Revert to any point, or mark baselines.
- **Done work out of the way.** Finished initiatives drop off the chart (**✓ N done** or D brings them back); done phases in active ones are greyed out.
- **Zoom levels.** W shows every phase on its own row, M shows initiatives with their phases on one line, Q shows visions and launches.
- **Presentation mode**, with your logo and colours. Choose exactly which stretch of time to show, such as everything since you last presented and the next six weeks.
- **A log of date changes.** When a phase's dates move, you're asked whether to log the change. **History › Date log** lists what you logged, grouped by day, so you can see what moved and when, and copy one change or a whole day as text or a picture for stakeholders. Presentations can include a "Dates that moved" slide.
- **Fits the screen.** On big monitors the chart scales up so timelines stay easy to read.
- **Export** to interactive HTML, an embeddable `<plan-chart>` script, SVG and PNG. The HTML opens with your zoom and open rows, and leaves out `// comments` (and, if you like, the date log) so it's safe to send outside the team.
- **Undecided** ideas, with or without a rough window.
- **Company view.** A `.planspace` file rolls several team plans into one high-level roadmap, each plan's goals grouped under its name. Links between teams (`after platform:au-region`) are drawn and checked, and any initiative opens its team's plan.
- **Updates.** New versions download in the background, a banner offers "Restart to update", and "What's new" shows the changelog.

## A quick tour

**Click a phase** for its dates, what it depends on and what it's required for (remove a link with ✕), and quick actions: done, a week earlier or later, delete.

![A phase card listing its dependencies](docs/screenshots/phase-card.png)

**Move a date** and you're asked whether to log it. Moves of the same phase are combined into one question.

![The question shown after a phase moves two weeks later](docs/screenshots/log-change.png)

**See what moved and when.** History › Date log groups the changes you logged by day. Copy one, or a whole day as text or a picture.

![The date log in History, with one day's changes](docs/screenshots/date-changes.png)

**See every team at once.** A company view rolls several team plans into one roadmap.

![The company view, with initiatives from the Shopping, Delivery and Platform teams](docs/screenshots/company.png)

**Present it** as slides: what shipped, an overview, key dates and what moved.

![The "At a glance" presentation slide](docs/screenshots/presentation.png)

**Light or dark**, following your system or your choice.

![The plan in dark mode](docs/screenshots/dark.png)

The file format is documented in [docs/format.md](docs/format.md). The examples are an online grocer, Example Inc.: see [examples/shop.roadmap](examples/shop.roadmap) and the company view of all four teams, [examples/company.planspace](examples/company.planspace).

## For people using it

1. Download the installer for your computer (`.dmg` for Mac, `.exe` for Windows) and open it.
2. Open Roadmap and choose **New plan**, or double-click any `.roadmap` file. To see several teams together, choose **Company view…** and pick their plans.
3. To let Claude draft and edit plans, install [Claude Code](https://code.claude.com/docs/en/setup) and sign in. Roadmap uses it with your own Claude account. Until it's connected, a small **Claude not connected** chip in the top bar walks you through it, and the Claude features stay hidden.

Plans are ordinary files. Put them in a shared drive or a git repository and everyone sees the same thing. If someone edits a file elsewhere (a text editor, a git pull, Claude Code), the app updates straight away and records the change in history.

## For developers

Requirements: Node 22+ and pnpm.

```sh
pnpm install
pnpm test              # core, ui and agent tests
pnpm typecheck
pnpm dev:desktop       # the desktop app (Electron) with hot reload
pnpm dev:web           # the same UI in a browser, with files in localStorage
pnpm dist:desktop      # installers into apps/desktop/release
pnpm release:desktop   # build and publish a release (see below)
```

### Releasing an update

1. Bump `version` in `apps/desktop/package.json`.
2. Add a `## <version> — <date>` section at the top of [CHANGELOG.md](CHANGELOG.md), written for the people who use the app. The test suite fails if it is missing.
3. Run `GH_TOKEN=… pnpm release:desktop`. It copies that section into the release notes and publishes the installers and update feed to GitHub Releases (`build.publish` in `apps/desktop/package.json`).

Installed apps check for updates at launch and every six hours. They download the update in the background, then show "Roadmap <version> is ready" with **Restart** and **What's new**. If the person ignores it, the update installs when they quit. After restarting, a "What's new" dialog lists every changelog section since the version they last saw. **Help → What's New** and **Check for Updates…** are in the menu.

If Electron's binary fails to download, run `node node_modules/electron/install.js`.

### Layout

```
packages/core     The .roadmap and .planspace parsers, scheduling, plan-health checks, edits, diffs. Pure TypeScript, no dependencies.
packages/ui       React UI: chart, popovers, panels, presentation, export, themes. Talks to its host only via `Platform`.
packages/agent    Claude integration: turns a comment or a problem into file edits, using a small set of tools.
apps/desktop      Electron shell: files, file watching, history, keychain, menus, installers, auto-update.
apps/web          The same UI in a browser. The starting point for the hosted version.
apps/viewer       A standalone read-only viewer, bundled into HTML exports and the embed script. The web and desktop apps build it from the current source (`apps/viewer/bundle.ts`), never from a saved copy.
```

### Design decisions

- **Electron for the desktop app.** Everything is TypeScript: the chart, the parser and the Claude agent run unchanged in the desktop app today and in a server or browser for the web version tomorrow. That is the same approach Figma takes. Installers come from electron-builder (signed `.dmg` and `.exe` once certificates are added), and updates arrive through electron-updater.
- **The file is the source of truth.** Every edit (yours, Claude's, or one made outside the app) is a minimal change to the text that keeps ids, comments and alignment. History is stored next to the app, so the folder you share stays clean.
- **`Platform` interface (`packages/ui/src/platform.ts`).** The UI never touches the file system or network directly. The desktop implements it over IPC; a hosted web version implements it over an API, with company accounts, shared workspaces and real-time collaboration. `.roadmap` files stay exportable and importable, like `.fig` files.
- **Claude.** The agent runs through Claude Code on the person's computer (the Claude Agent SDK, pointed at their own `claude` and its sign-in), with every built-in tool, setting and connector turned off. Its only tools are `shift_item` (moves dependents, never fixed dates), `set_flag`, `edit_lines`, `check_plan` and, in replan mode, `propose_option`. Every result is re-parsed, and a broken file is never saved. The hosted version will call Claude from its own backend.

### Roadmap

- [ ] Hosted web version: accounts, shared workspaces, comments stored per plan, live collaboration.
- [ ] `gantt` CLI: `gantt check` and `gantt export --format svg|png|html` for CI and scripts.
- [ ] Code signing and notarisation, and pointing `build.publish` in `apps/desktop/package.json` at the real GitHub repository. Automatic updates on macOS only work for a signed app.
