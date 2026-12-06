# Workshop for Claude: design

Status: V1, Workshop 1.27.0. Decided 2026-12-04.

## Why

Claude desktop, Claude Code and opencode now cover chat and agent screens better than Workshop can. What they do not have is a manager's own record: tasks, 1:1 notes, receipts, goals, roadmaps, notes and the product knowledge base. Workshop keeps that record as plain files on the manager's computer. V1 makes that record usable from any of those tools, without moving it anywhere.

- **Workshop is the private, local system of record.** No accounts, no Workshop server, no HR integrations (no Lattice sync). A read-only Lattice import may come later if copying goals by hand becomes a chore.
- **Claude is the interface.** An MCP server serves the data; a plugin adds three manager skills on top.

## Pieces

| Piece | Where | What |
| --- | --- | --- |
| Manager tools | `agent/lib/manager-tools.mjs` | One module: the tools below, over the data folder. No network, no dependencies. |
| Local MCP server (stdio) | `workshop mcp serve` | For Claude desktop and Claude Code. Reads the data folder directly, so Workshop's agent need not be running. |
| Agent MCP endpoint | `POST /api/mcp` (existing) | The same tools, named `workshop__<tool>`, beside the connector tools. opencode already uses it (eng-agents' installer wires it). |
| Plugin | `plugin/` and `.claude-plugin/marketplace.json` | `workshop` plugin: skills `one-on-one-prep`, `weekly-status`, `standup`, and the MCP server. |
| Setup | `workshop mcp setup` | Adds the server to Claude desktop, prints the Claude Code command, copies the skills to opencode. |
| Access switches | `workshop mcp access` | Which areas Claude may read and change (below). |

## Tools

Reads:

| Tool | Area | Returns |
| --- | --- | --- |
| `brief` | tasks (+ people) | Today's picks, overdue, due this week, follow-ups due on people you wait on, done this week; 1:1s due when People is allowed. |
| `tasks_list` | tasks | Tasks by view: `open`, `today`, `waiting`, `done` (with `since`), filtered by `person` or `query`. |
| `people_list` | knowledge | The directory: name, handle, role, relation (report, manager, peer, contact), what they own. |
| `person` | people | One person: role, 1:1 cadence and last date, open follow-ups (`- [ ]` lines) from the last 1:1 note, receipts in a period, tasks with them, this quarter's goals. |
| `one_on_one_notes` | people | A person's 1:1 notes, newest first (`count`, or one `date`). |
| `roadmaps_list`, `roadmap` | roadmaps | Roadmaps; one roadmap's goals, lanes and items with dates and status. |
| `notes_search`, `note_read` | notes | Search note titles and text; read one note. |
| `validation_status` | knowledge | Per product, its Acceptance flows (product note) and what Tandem last proved about each in the workspace's `.work`: pass, flaky, fail or untested, when and from where, plus PR reviews' checks. `verdict`: ready, flaky, gaps, failing, no-flows. Same data as Builds' Ship check (`agent/lib/ship-check.mjs`). |
| `knowledge` | knowledge | No product: products and glossary. With a product: its fields, glossary words, owners, product note and the team handbook (what `Get-Knowledge.ps1` prints). |

Writes (local, small, undoable in the app):

| Tool | Area | Does |
| --- | --- | --- |
| `task_add` | tasks | Adds a task to Tasks (title, notes, due, today, waiting on a person, value, effort). |
| `task_done` | tasks | Marks a task done. |
| `note_append` | notes | Appends text to a note, or to today's daily note (made if missing). Never replaces text. |
| `receipt_log` | people | Logs a win, feedback, growth or note line about you or a person. |

Writes use the data format's rules (rev check, change stamps, merge on conflict, `docs/data-format.md`), so an open Workshop window merges them like another window's edit.

## Privacy

- **Nothing leaves the computer through Workshop.** The server talks only over stdio (or `127.0.0.1` with the agent token). What Claude reads goes to whichever model provider that Claude app uses: on a work key, the employer's provider.
- **Areas, each on or off:** `tasks`, `notes`, `roadmaps`, `knowledge`, `people`, and `writes`. Kept in `~/.workshop/ai-access.json`. **`people` is off by default**, because People promises that notes about other people never leave it. Turn it on with `workshop mcp access people on`. The 1:1 prep skill says how when it is off.
- **Concerns never leave People**, even with `people` on: receipts of kind `concern` are never returned.
- People's private files stay private to other Workshop apps; only this server, with `people` on, reads them.

## Skills (plugin)

| Skill | Uses | Output |
| --- | --- | --- |
| `one-on-one-prep` | `person`, `one_on_one_notes`, `tasks_list` | Talking points: wins to recognize, follow-ups, blockers as questions, growth topics, 3 questions. Drafts only; never rates or compares people. |
| `weekly-status` | `brief`, `tasks_list done`, `roadmaps_list`, `roadmap` | A short weekly status: shipped, in progress, risks, next week. |
| `standup` | `brief`, `tasks_list` | Yesterday, Today, Blockers in plain words. |
| `ship-check` | `validation_status` | Ready, Flaky, Has gaps or Failing per product, what failed, what has no test yet, and what still needs a hands-on check. |

The same skill files work in opencode (it reads `SKILL.md` folders from `~/.config/opencode/skills`); `workshop mcp setup` copies them there.

## Install

- **Claude Code:** `/plugin marketplace add adavidson21/workshop`, then `/plugin install workshop@workshop`. Needs the `workshop` command on PATH (the installer puts it in `~/.workshop/bin`).
- **Claude desktop:** `workshop mcp setup` adds `workshop` to `claude_desktop_config.json` with full paths (desktop apps do not see your shell's PATH). Restart Claude desktop. Add the plugin's skills from the same marketplace where the app offers plugins.
- **opencode:** already wired to `/api/mcp` by eng-agents' installer; `workshop mcp setup` copies the skills.

## Connected AI (in Workshop)

Workshop shows its Claude side in the app, so you can see and steer it without a terminal:

- **Settings, Connected AI** (`#/settings/ai`): Connect Claude desktop (what `workshop mcp setup` does) and copy the skills to opencode with one button each, copy the two Claude Code commands, and switch each area on or off (what `workshop mcp access` does). Changes are made from Workshop on this computer only (`/api/ai`, docs/agent-api.md, Connected AI).
- **The activity log:** every manager tool call is logged with `by: "ai"`, the app's name (`client`: Claude, Claude Code or opencode, from the MCP client's `clientInfo`) and one plain line, such as `Read Sam Lee's 1:1 prep` or `Added the task "Book the offsite"`. Never the arguments or the answer. `workshop mcp serve` writes the log itself, so it works without the agent running.
- **Needs you, AI apps today:** today's lines, the same line folded with a count, and how many changes. See all opens Settings, Connected AI.
- **Added by Claude:** a task added with `task_add` carries `from: {app: "claude"}` (`"opencode"` through `/api/mcp`), and Tasks marks its row.

## Not in V1

- Lattice or any HR sync (maybe a read-only goals import later).
- Remote (HTTP) access from claude.ai on the web: it would need Workshop reachable from the internet.
- Writes to roadmaps, goals or 1:1 notes, and deleting anything.
- MCP resources and prompts: tools only, since every client supports them.
