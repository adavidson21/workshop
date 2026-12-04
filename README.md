# Workshop

[![checks](https://github.com/adavidson21/workshop/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/adavidson21/workshop/actions/workflows/checks.yml)
[![release](https://img.shields.io/github/v/release/adavidson21/workshop)](https://github.com/adavidson21/workshop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**An engineering manager's private record, kept on your own computer and usable from Claude: tasks, 1:1 notes, people, roadmaps, notes and your product knowledge, with no accounts and no server holding your data.**

**Live:** [workshop.alexisdavidson.org](https://workshop.alexisdavidson.org) runs in the browser with nothing to install.

![Workshop's Tasks app: today's short list, what's up next and what waits on others](docs/images/tasks.png)

## Why

AI apps like Claude desktop, Claude Code and opencode now handle the chat and the coding agents. What they don't have is what a manager knows: what you owe people, what came up in last week's 1:1, who shipped what this quarter, where the roadmap stands and how your products work. That record is private, so it shouldn't live in a shared HR tool or someone else's cloud.

Workshop keeps it as plain files on your computer, gives you focused apps to keep it up to date, and serves it to Claude as an MCP server with skills for 1:1 prep, weekly status and standup. Claude does the talking; Workshop remembers.

## Use it from Claude

Install Workshop (below), then:

- **Claude Code:** `/plugin marketplace add adavidson21/workshop`, then `/plugin install workshop@workshop`. You get the tools and three skills: `one-on-one-prep`, `weekly-status` and `standup`.
- **Claude desktop:** run `workshop mcp setup`, then restart Claude desktop.
- **opencode:** already connected through Workshop's agent (eng-agents' installer); `workshop mcp setup` adds the skills.

Then ask things like "prep my 1:1 with Sam", "draft my weekly status" or "add a task to follow up with Priya on Friday". People data (receipts, 1:1 notes, goals) is off for Claude until you run `workshop mcp access people on`, and concerns never leave People. Design and the full tool list: [docs/manager-mcp.md](docs/manager-mcp.md).

## How it's built

```mermaid
flowchart LR
  subgraph Browser["Browser (or installed PWA)"]
    shell["Shell<br/>rail, routing, palette"] --> apps["Apps in iframes<br/>Tasks, People, Notes,<br/>Roadmaps, Chat, Bench"]
    apps -->|"SDK only"| shell
  end
  shell -->|"paired, 127.0.0.1"| agent["Workshop agent<br/>Node, standard library only"]
  agent --> files[("Plain files<br/>in your data folder")]
  agent --> conn["Connectors<br/>Azure DevOps, GitHub,<br/>opencode, Cloudflare, MCP"]
  claude["Claude desktop,<br/>Claude Code, opencode"] -->|"MCP: workshop mcp serve"| files
  conn --> tandem["Tandem coding agents<br/>(eng-agents)"]
```

- **No build step and no framework.** The site is plain ES modules, HTML and CSS served as static files by a Cloudflare Worker. Without the agent, data stays in the browser.
- **A local agent with zero npm dependencies.** `agent/` serves the UI on `127.0.0.1`, stores data as plain files and runs connectors. A browser pairs with it once, and only allowed sites can reach it.
- **Apps are folders with a manifest.** Each app talks to the shell, data and connectors only through one SDK (`shared/workshop-sdk.js`). CI checks those boundaries and that any app can be pulled out on its own.
- **Contracts are written down.** Every interface between parts has a doc and a JSON Schema with examples in [docs/](docs/README.md), and contract tests hold the code to them.
- **No third-party requests.** Fonts and libraries are vendored with checksums, and a Content-Security-Policy on every page allows only this site and `127.0.0.1`.

**Tech:** vanilla JavaScript (ES modules), Node.js 22 (standard library only), Cloudflare Workers, a PWA with an offline service worker, PowerShell and Bash installers, Playwright end-to-end tests, GitHub Actions on Linux, Windows and macOS.

**Quality:** about 1,900 unit and contract tests (`node --test`), 20+ Playwright suites that drive the real UI (including a run against a real opencode server), and layout checks at four screen sizes, all on every pull request. Releases are tagged automatically from green builds on `main`.

**Tandem:** the coding agents come from [eng-agents](https://github.com/adavidson21/eng-agents), a separate repo by the same author. Workshop runs them through its opencode connector and shows their progress on each task.

## What's inside

| App | What it's for | Needs |
| --- | --- | --- |
| **Needs you** | A panel from the top bar on every app: what waits on you across apps, what's coming up, Weekly status and the **Get started** checklist | Nothing |
| **Tasks** | Decide what to work on next; plan your day | Nothing (Azure DevOps or GitHub adds your work items and PRs) |
| **Chat** | Talk to opencode on your own model: any agent and model, /commands, @files, tool calls and diffs, permission prompts. Its Hub agent asks Tandem or captures a task, receipt or note. For a terminal or file editing, `/tui` opens opencode itself | opencode and an AI provider (captures work without them) |
| **Agents** (Builds, a tab in Tasks) | Every piece of work as a card, from request to resolved, with Tandem's coding agents on each card; one Inbox for what needs you, PR reviews included | Nothing for the board (Azure DevOps adds your backlog; Azure DevOps or GitHub adds PRs waiting on you; the agents need opencode and an AI provider) |
| **Roadmaps** | Team and project roadmaps | Nothing (Azure DevOps can import Epics and Features) |
| **People** | 1:1 prep, notes, goals and "receipts" for reviews | Nothing |
| **Notes** | Your notebook of Markdown files | Nothing |
| **Bench** | Is Tandem helping? Its eval results: the lift over a plain prompt, history and compare | Tandem (eng-agents) and opencode on this computer |
| **Settings** | People, teams, Azure DevOps, GitHub, Cloudflare, Google Play, repos, apps on or off | Nothing (Cloudflare and Google Play: your own computer, a token or key in its secret store; Tandem proposes changes and releases, you approve them) |

Every app can be turned on or off, so you only see what you use. More on each app: [docs/guide.md](docs/guide.md).

## Get started

### Step 1: Pick your setup

| | Try it | Personal computer | Work computer |
| --- | --- | --- | --- |
| **Best for** | A quick look | Your own laptop | A company laptop |
| **Install** | Nothing | One command | One command |
| **Admin rights** | No | No | No |
| **Where data lives** | Your browser | Files on your computer | Files on your computer (company OneDrive if you choose) |
| **Azure DevOps sync** | No | Yes | Yes |
| **Dispatch (AI agents)** | No | Included | Off unless you add it |

Not sure? Use **Personal** at home and **Work** on a company laptop. You can start with **Try it** and install later.

#### Try it (no install)

Open https://workshop.alexisdavidson.org in Chrome or Edge. That's it. To look around first, click **Try it with sample data** on the welcome card. Your data is saved in this browser, so export it (Settings, Data & backups) before clearing browser data.

#### Personal computer

1. **Run the installer** as yourself (not as admin):
   - **Windows**, in PowerShell:
     ```
     irm https://workshop.alexisdavidson.org/install.ps1 | iex
     ```
   - **Mac or Linux**, in Terminal:
     ```
     curl -fsSL https://workshop.alexisdavidson.org/install.sh | bash
     ```
   It installs anything missing (Node, opencode, git), Workshop and Tandem, then starts Workshop and opens it once to sign your browser in. It takes a few minutes.
2. **Connect an AI provider** (only for coding agents). On Windows the installer asks. On a Mac or Linux, open a new Terminal and run `opencode auth login`. Using your company's model or one you host (Ollama)? See [opencode on your repos](docs/opencode.md#2-connect-a-model).
3. **Open https://workshop.alexisdavidson.org** in the same browser and click **Connect** on the left rail.
4. **Teach opencode your repos.** Follow [opencode on your repos](docs/opencode.md), also in Workshop: Chat, **How to use it on your repos**. It covers where each repo's `AGENTS.md`, the workspace map, `/memory`, your private preferences and company rules go.

Don't want coding agents? Run `$env:WORKSHOP_DISPATCH='0'` (PowerShell) or `export WORKSHOP_DISPATCH=0` (Terminal) before the installer.

#### Work computer

Work mode runs Workshop from a copy on your computer that changes only when you update it. No website can reach it, and your data stays in the Workshop folder on your computer. To have it backed up, move it to your company OneDrive with `workshop data-folder --onedrive` (or install with `WORKSHOP_ONEDRIVE=1`).

> **Before you start:** if you're unsure your company allows it, share [docs/for-security-teams.md](docs/for-security-teams.md) with your security team. It explains what Workshop stores and where it sends data.

1. **Run the installer** as yourself (not as admin):
   - **Windows**, in PowerShell:
     ```
     irm https://workshop.alexisdavidson.org/install-work.ps1 | iex
     ```
   - **Mac**, in Terminal:
     ```
     curl -fsSL https://workshop.alexisdavidson.org/install-work.sh | bash
     ```
   It needs no admin rights and leaves Dispatch out. Workshop opens when it finishes.
2. **Open it any time** from the Start menu: **Workshop** (starts it if needed and opens it). **Restart Workshop** and **Stop Workshop** are next to it. On a Mac, run `workshop up`.

If your company blocks piping a script into PowerShell, use the by-hand steps in [docs/install.md, Work mode](docs/install.md#work-mode). To add Dispatch at work (only if your company allows a coding agent), see [Dispatch in work mode](docs/install.md#work-mode).

### Step 2: Follow Get started

The first time, the **Needs you** panel opens with a **Get started** checklist (it opens from the top bar any time after). Each step ticks itself off when it's done, tells you exactly what to do, and can be skipped:

1. **Connect Workshop:** pick Just this browser (nothing to install), Work computer or Personal computer.
2. **Add yourself** in Settings, Directory.
3. **Back up your data:** company OneDrive at work, or any folder your computer backs up.
4. **Connect Azure DevOps** (optional): create a personal access token with **Work Items (Read & write)** and **Code (Read)**, then click **Add token** on its connection in Settings (or run `workshop pat`). It goes into this computer's secret store.
5. **Pick your apps:** turn off what you won't use.
6. **Add your team** and its area paths (skipped without Azure DevOps).
7. **Add your first task** in Tasks and **log your first receipt** in People.

When the checklist is done, you're set up. **Hide** puts it away; **Get started** in the panel's More menu brings it back.

## Your day in Workshop

- **Morning:** Workshop opens on **Tasks' Today**. **Needs you** in the top bar (its count is on the button) lists everything waiting on you in the other apps.
- **Any time:** press `Ctrl+.` (`Cmd+.` on a Mac) to capture from anywhere: `t` task, `w` waiting on someone, `r` receipt, `n` note, `p` roadmap idea, `?` ask Tandem.
- **New requests and building:** the **Agents** tab in Tasks.
- **1:1s:** **People** preps you with what changed since last time.
- **End of day:** **Wrap up** on Tasks' Today. On Fridays, **Weekly status** in Needs you drafts your update.

Shortcuts: `Alt+1`, `Alt+2` and so on switch apps, in the order they are on the rail (drag them, or `Alt+Shift+Up` and `Down`, to reorder). `Ctrl+K` (`Cmd+K`) opens the command palette.

**Want it in its own window?** In Chrome or Edge, click **Install** on the rail. Workshop then opens like a desktop app, with a taskbar or dock icon, and works offline.

## Everyday commands

Run these in a terminal. Start with `workshop doctor` whenever something seems off.

| Command | What it does |
| --- | --- |
| `workshop up` | Start Workshop if needed and open it |
| `workshop restart` | Restart Workshop (`--opencode` also restarts opencode) |
| `workshop stop` | Stop Workshop |
| `workshop export --readable` | Copy your data as spreadsheets and documents into the `Readable copy` folder of your data folder |
| `workshop doctor` | Check everything and say what to fix (`--sizes` also lists the largest files in your data folder) |
| `workshop pat` | Save or renew your Azure DevOps token from a terminal (Settings, Tokens & sign-ins does the same) |
| `workshop apps` | Turn apps on or off (also in Settings, Apps) |
| `workshop data-folder` | Show where your data is (`--onedrive` moves it there) |
| `workshop update` | Work mode: update everything to the newest release |

**Updating a personal install:** run the install command again. It updates everything and keeps your settings.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Something isn't working | Run `workshop doctor` and follow what it says |
| Dispatch says "Agent not found" | `workshop restart --opencode` |
| `workshop` isn't recognized | Open a new terminal window, or use `node workshop/workshop.mjs` |
| The installer is blocked at work | Use the [by-hand steps](docs/install.md#work-mode) |
| opencode or Tandem failed to install | Workshop still works without them; run the installer again later |
| No **Install** button in the browser | Your company's browser policy may block web app installs |
| No **Connect** button in work mode | Expected: work mode doesn't need it |

## Privacy and security

Workshop talks only to its own site, `127.0.0.1` on your computer, and the systems you set up in Settings (like Azure DevOps). The one exception is Dispatch, whose coding agents send work to the AI provider you connect. Start at login is off until you turn it on, and nothing needs admin rights.

- What Workshop stores and sends: [docs/security.md](docs/security.md)
- For your security team: [docs/for-security-teams.md](docs/for-security-teams.md)
- Testing with your team at work: [docs/team-testing.md](docs/team-testing.md)

## More docs

- [Using Workshop](docs/guide.md): every app in detail
- [Installing Workshop](docs/install.md): every install option, setting and command
- [Run modes](docs/run-modes.md): browser, personal and work mode
- [Local and self-hosted models](docs/local-models.md): running Tandem on Ollama or your company's own model server
- [Developing Workshop](docs/development.md): code layout, adding an app, tests, shipping
- [Contracts](docs/README.md): the interfaces between Workshop's parts

## License

[MIT](LICENSE). Bundled fonts and libraries keep their own licenses: `shared/fonts/OFL-*.txt` and `shared/vendor/LICENSE-SheetJS.txt`.
