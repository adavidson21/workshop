# Chat: opencode in Workshop

The Chat app (`apps/chat`, its own rail app since Builds 4.8.0; before that Builds' Chat tab) is opencode with a better screen. Since **Chat 2.0.0** (opencode connector 1.15.0) it works like the opencode TUI and can replace opening opencode in a terminal: any agent and model, slash commands, `@` files, `!` shell commands, undo and redo, compact, every session in the workspace, and tool calls, diffs, thinking, to-dos and permission prompts right in the thread. The **Hub** agent keeps the one box that asks Tandem or captures a task, receipt or note ([hub.md](hub.md)). Since **Chat 4.0.0** you can paste or drop **pictures** into a message. Plans: `claude/conversations-v1-plan.md`, `claude/chat-opencode-v1-plan.md` and `claude/chat-workbench-v1-shipped.md` in the Workshop project.

**Chat 5.0.0** (opencode connector 1.42.0) is smaller on purpose: the workbench (Terminal, Files, Side chat, Second chat), Changes with Review code, and Rewrite a draft are gone. opencode and Claude's desktop app do those well and keep improving; Chat keeps the chat, the Hub and Quick answers. `/tui` opens the chat in opencode's own window for anything else.

## Where things are

- **Sidebar.** New chat, search (titles), the list grouped by Today, Yesterday, Previous 7 days and Older, with Rename and Remove on each row. **Chats** lists the chats you started, hub threads, and sessions you continued from All sessions. The **All** toggle beside search (All sessions) adds every top-level opencode session in the workspace (runs, PR reviews, the terminal), like the TUI's `/sessions`; open one and send a message to continue it there, which lists it under Chats. The sidebar collapses (`builds.runs.chatSide` in this browser); on a phone it is a drawer.
- **The chat in view.** Turns in a centered column. Your turns show the agent they went to and any attached files. opencode's answer is one block per turn: text as Markdown (code blocks with Copy, tables, lists), **Thinking** folded, each tool call as a line you can open (output, or the diff for edits; diffs and failures open by default), to-dos as a checklist, a subagent's call with **Open** to read its session. Under it: agent, model, tokens and cost. The header has Undo, Redo (after an undo), Compact, Open in the opencode terminal, and Stop while it works, plus the context size and cost by the composer.
- **The composer.** An **agent** picker and a **model** picker (Default model leaves it to the agent or opencode). Pickers remember your last choice in this browser and each chat keeps its own. Builds and other agent runs use Settings, opencode, **Model for agent runs** instead.
- **New chat.** The same composer. Its agent list starts with **Hub**, which swaps in the hub's box: a capture (or go) is handled right there and is not listed; anything else becomes a chat with the hub's answer as the first turn. The top bar's Capture "ask" (`#/chat/hub/<text>`) always opens on the Hub.

## Keys and what you can type

| Type or press | Does |
| --- | --- |
| Enter, Shift+Enter | Send, new line |
| Tab, Shift+Tab | Next or previous agent (as in the TUI) |
| `/` | Commands: Chat's own (`/new`, `/undo`, `/redo`, `/compact`, `/models`, `/agents`, `/sessions`, `/export`, `/tui`, `/details`, `/help`) and every opencode command (yours and Tandem's). `//` sends a message that starts with `/`. `/tui` opens the chat in opencode's own terminal window |
| `@` | Workspace files (opencode's file search); picked files go with the message |
| `!command` | A shell command run through opencode in the workspace (its shell mode) |
| Up (empty box) | Your last message |
| Esc twice | Stop opencode |
| Paste or drop a picture | It goes with the message (Pictures below) |
| Alt+N | New chat (Chat 4.2.0; browsers keep Ctrl+N for a new window) |
| Alt+Up, Alt+Down | The chat above or below in the sidebar |
| Alt+J | The next chat that needs you |

Your message shows in the thread as soon as you send it, even before opencode has stored it (opencode takes prompts asynchronously, so its first reads can miss it); a New chat shows it with Starting... while the session is made (Chat 2.4.0). A message sent while opencode is working waits in a queue under the thread and goes when it is done (Stop clears the queue). Undo takes back your last message and its file changes and puts its text back in the box; the turns stay hidden until Redo, and your next message drops them, as in the TUI.

## Rules

1. **opencode decides what an agent may do.** Chat sends each message to the agent you picked (none named: opencode's default agent) with the model you picked. opencode's own permission settings apply exactly as in the terminal; when it asks, the prompt shows in the chat (Allow once, Always allow, Reject) and in Builds' Inbox. Questions from an agent are answered in the chat too. Subagents' prompts show in their parent chat.
2. **Hub threads stay read only by default.** A hub thread's follow-ups go to Tandem's read-only `chat` agent (eng-agents Core 2.14.0) unless you pick another agent.
3. **Nothing happens on its own.** opencode acts only on a message, a command or a click. Make it a spike asks for a confirm; Save as note goes to Notes as a handoff ([handoffs.md](handoffs.md)).
4. **opencode is always on.** Since Chat 2.2.0 (connector 1.17.0) there is no separate AI switch: Chat, the hub and Writing work whenever the opencode connector is on and ready. Turning the connector off in Settings is the off switch. While it is off or not ready, New chat is the Hub's box, which still captures with simple rules, and a line under it says why.
5. **Workspace only.** Sessions are the workspace's; `@` files must be inside the workspace (the connector checks). Long tool output is cut (start and end kept) and workspace paths are shown relative to it.
6. **Escape everything.** Your turns render as text; opencode's as escaped Markdown (`apps/chat/js/md.js`) with code, bold, italics, lists, tables, quotes and http(s) links only.

## Pictures (Chat 4.0.0)

Paste (Ctrl+V) or drop a PNG, JPEG, GIF or WebP on the composer (`js/images.js`), in a chat or a side chat. It shows above the box with an x to take it out, and goes with the message as a file part opencode passes to the model. Up to 4 per message.

- Workshop's agent takes 1 MB per request, so a big picture is shrunk in the page first: at most 2000 pixels on its long side, then smaller or as a JPEG until it fits (about 880 KB of base64 for all of a message's pictures). A paste that also carries text (copying from a document) pastes the text.
- Pictures show in the thread; click one to see it full size. The turns never carry them: the page asks for each one once with `chat.image`.
- Pictures go with a message, not a `/command` or `!shell` line. With an opencode 2.x background service, Chat says it cannot send them.

## Chat 4.1.0 (connector 1.29.0)

More of what Claude's desktop app has, from a review of the gaps (Workshop project doc `claude/desktop-gaps-v1-shipped.md`).

### Context meter

In the composer's bar: how full the model's context window is (a ring and a percent), from opencode's own token counts for the last answer and the model's window size from opencode's provider list. Its tooltip has the numbers and the cost so far. Past 75% it turns amber and offers **Compact** (`/compact`); past 90%, red. A model whose window opencode does not know shows the token count instead.

### Suggested next prompt

After an answer, one short message you might send next shows above the box: click it, or press Right arrow in the empty box, to put it in the box (it is never sent for you). The connector's `chat.suggest` asks the chat's model in a scratch session that sees only the last exchange (your message and the answer, cut short), never the chat or the files, with Tandem's read-only `chat` agent (or opencode's `plan`), then deletes that session. One small request per answer; the same answer is never asked twice. Turn it off in Settings, opencode connector, **Suggest a next prompt in Chat**. It is off while **Local model** is on ([local-models.md](local-models.md)).

### Archive and search

- **Archive** (a chat's row) takes it out of the list and keeps its thread; **Archived (n)** at the bottom of the sidebar lists them, with **Unarchive**. Sending a message in an archived chat brings it back. Chat keeps up to 300 chats (archived ones count).
- **Search** filters titles as you type; from three letters it also searches what was said (`chat.search`), archived chats included, under **In messages** with the matching words. The connector reads each chat's messages from opencode once, then again only after new activity.

### PDFs

Attach a PDF with the paperclip, or paste or drop it on the composer, next to pictures. It goes up in pieces (`chat.attach`, since Workshop's agent takes 1 MB per request) into the data folder (`chat/attachments/`, mode 0600), then with the message as a file part opencode passes to the model, and the file is deleted. Up to 3 per message, 20 MB each; pieces nobody sent are deleted after an hour. Whether the model can read PDFs is up to the model. Other files: put them in the workspace and type `@`.

### Several chats at once (Chat 4.2.0)

- A chat that finishes, or starts waiting on you, while you look elsewhere (another chat, another app, or the window in the background) gets a dot in the sidebar until you open it, and those chats sit in a **Needs you** group at the top.
- **Turn on alerts** at the bottom of the sidebar: the browser asks once, then a notification comes when a chat finishes or needs you and Chat is out of sight; clicking it opens the chat. **Alerts on** turns them off again (kept in this browser). Tandem's runs and PR reviews (sessions from outside Chat) are left to Builds, which alerts for those.
- Keys: Alt+N, Alt+Up and Alt+Down, Alt+J (Keys above).

## Chat 4.6.0 (connector 1.39.0): the rest of opencode's terminal

What the TUI does that Chat did not, now in Chat:

| opencode TUI | Chat |
| --- | --- |
| Variant (reasoning effort) cycle | A picker beside the model, shown when the model has variants (`chat.options` `models[].variants`). `chat.start` and `chat.send` take `variant` |
| `/fork`, fork from a message | `/fork`, and **Fork from here** on an answer: `chat.fork` |
| Revert to a message | **Undo from here** on one of your messages: `chat.undo` with `message`. Redo brings it back, as for `/undo` |
| Copy a message | **Copy** on every message |
| `/copy`, `/export` | `/copy` (the whole chat as Markdown); Save as note stays `/export` |
| `/rename` | `/rename <name>`, or `/rename` alone to edit the name in the sidebar. A rename now changes the opencode session's title too |
| `/status`, `/mcp` | `/status`: MCP servers with Connect and Disconnect, language servers, formatters (`chat.status`, `chat.mcp`) |
| `/share` | Left out on purpose: it publishes the chat on opencode's site |

`tests/chat-e2e.py` checks the effort reaching the model, Fork from here, Undo from here and `/status` with real opencode.

## Chat 4.7.0 (connector 1.41.0): warm up

A new chat's first answer used to come in bursts: the text stopped for about a second, two or three times, then jumped. The cause is in opencode, not the chat: the first answer after opencode starts is when it loads its plugins and model catalog, and that work holds up its text stream. Every answer after it streams smoothly, new chats included. A local model server has a cold start of its own: Ollama unloads a model after 5 idle minutes and takes seconds to load it again.

So the connector warms both up in the background (`lib/warm.mjs`): one tiny answer ("OK") in a scratch session, which it deletes right after. It uses opencode's read-only `plan` agent with its tools on, because a warm up with tools off loads the plugins but leaves the tool setup for your first answer, which then still pauses. It runs once each time opencode connects, and again (`chat.warm`) when Chat comes into view or you click into it after a local model sat idle for 4 minutes. It skips while any session is working. Settings, Connectors, opencode, **Warm up the model** turns it off.

Measured with opencode 1.19.6 and the stand-in model: without the warm up, the first answer had three pauses of 0.7 to 1.2 seconds while streaming; after it, none.

## Chat 4.5.0 (connector 1.38.0): live answers and Quick answers

### Live answers

Before 4.5.0 the page read a busy chat once a second with `chat.messages`, which returns what opencode has stored, and opencode stores an answer's text when the step ends. So nothing of an answer showed until it was done. Now:

- The connector passes opencode's stream on for the chats a page read in the last two minutes (`lib/chat-live.mjs`): `chat.text` `{session, part, text}` with the text so far of the part being written (at most every 80 ms, cut at 20,000 characters), and `chat.changed` `{session}` when anything else moved (a tool call, a step, a prompt, busy or idle).
- The page puts the streamed text into the turns it last read (`js/live.js`), and reads the chat again at once on `chat.changed`. While events come, the poll slows to every 3 seconds.
- The page updates in place (`js/morph.js`) instead of rebuilding every node, so a selection in the thread, hover states and pictures survive an answer streaming in. A focused box is left alone.

`tests/chat-e2e.py` measures it with real opencode and a stand-in model that writes slowly: the text shows about 0.3 seconds after the model starts and grows in 40 or more steps; before, it showed only at the end.

### Quick answers

For a question that the notes answer ("when do we release?", "who owns billing?"). The agent that answered before (Tandem's `chat`, or `/hub`) reads the config, the repo map, product notes and code with one tool call after another, and each call is another full request to the model: on a small local model it felt like deep research.

- **Where.** A question in the Hub (it ends with `?` or starts like one: what, how, why, who, when, where, which, is, can, does, should, explain...; Capture's `?` too) opens a chat with a quick answer. **Quick** in the agent picker (after Hub in New chat, first in a chat) does the same in any chat, and a quick chat's follow ups stay quick.
- **How.** The connector's `chat.quick` (`lib/quick.mjs`) scores the knowledge base against the question: Notes' notes (not History or templates), Settings' products and glossary, and the workspace repo map, cut at their headings. It sends the best passages (up to 6,000 characters with Local model on, 9,000 otherwise) in the request's system text, with no tools, and the answer streams like any other. It ends with a Sources list; a Notes note there opens in Notes.
- **Agent.** Tandem's `quick` agent (eng-agents Core 4.19.0) has no tools and a short prompt that replaces opencode's long one: about 1,900 characters in all with the stand-in model, against about 11,900 with `plan`. Without it Chat uses `plan` with tools off; opencode keeps that for the session, so in such a chat a message to another agent (or Go deeper) continues in a new chat.
- **Go deeper** under a quick answer sends the same question to Tandem's `chat` agent (else `plan`, else `build`), which reads code and files.
- Quick takes words only: pictures, PDFs and `@` files need another agent.

## Sources

When an answer ends with a `Sources:` list (Tandem's hub and chat agents always add one), Chat shows it as chips under the answer (`js/sources.js`, [knowledge.md](knowledge.md), Citations): a Notes note has **Open** and **That's wrong** (both open it in Notes, the second with a reminder to fix the line there), a Settings file opens its page, and anything else is shown as a path. Only a list at the very end counts; the text is escaped like the rest of the answer.

## Connector actions

| Action | Write | Args | Result |
| --- | --- | --- | --- |
| `chat.options` | no | | `{kind, version, agents, subagents, models, defaults, commands, can: {shell, undo, compact, files, images, side, terminal, pdf, changes, suggest, review, quick, fork, status, effort}}`. Agents are opencode's primary agents (hidden ones left out); models are those of connected providers, each with `context` (its window in tokens) when opencode knows it (1.29.0) and `variants` (its reasoning efforts) when it has any (1.39.0) |
| `chat.start` | yes | `text`, optional `agent`, `model: {provider, id}`, `files`, `images` | `{session}`: a new session with its first message |
| `chat.send` | yes | `session`, `text`, optional `agent`, `model`, `files`, `images` | `{ok}`. 409 while opencode is still working (Chat queues instead). Any session in the workspace; sending in one from All sessions lists it. `images`: up to 4 `{name, mime, data}` (base64; PNG, JPEG, GIF or WebP, checked against their first bytes), at most 920,000 characters together |
| `chat.image` | no | `session`, `message`, `part` | `{mime, data}`: one pasted picture of a turn (`parts` mark them `image: true` with their `part`) |
| `chat.quick` | yes | `text`, optional `session`, `model` | `{session, sources}` (1.38.0): a quick answer from your notes, in that chat or a new one (Quick answers above). `chat.messages` says `quick: true` for such a chat. `chat.send` in a quick chat whose session has tools off answers `{ok, session, moved: true}`: the message went to a new chat |
| `chat.command` | yes | `name`, optional `session`, `args`, `agent`, `model` | `{session}`: runs `/name args`, in a new chat when there is no session. Returns at once; an error from opencode shows on the chat |
| `chat.shell` | yes | `command`, optional `session`, `agent`, `model` | `{session}`: `!command` through opencode, as above |
| `chat.undo` | yes | `session`, optional `message` | `{ok, text}`: reverts the last message not yet undone (and its file changes), or (1.39.0) one of your messages and everything after it; `text` is that message |
| `chat.fork` | no | `session`, optional `message` | `{ok, session, title}` (1.39.0): a new chat copied from this one, whole or up to and including `message` (opencode's fork). Titled "... (copy)" |
| `chat.status` | no | | `{version, mcp: [{name, status, error?}], lsp: [{name, status, root}], formatters: [{name, on, extensions}]}` (1.39.0): opencode's `/mcp`, `/lsp` and `/formatter` |
| `chat.mcp` | yes | `name`, `on` | `chat.status`'s result after connecting or disconnecting that MCP server (1.39.0) |
| `chat.redo` | yes | `session` | `{ok}`: brings back what undo took back |
| `chat.compact` | yes | `session`, optional `model` | `{ok}`: opencode summarizes the session (the chat's last model when none is given) |
| `chat.files` | no | `query` | `{files}`: up to 50 workspace paths for `@` |
| `chat.messages` | no | `session` | `{session, from, title, listed, busy, waiting, prompts, activity, revert, parent, agent, model, totals: {cost, context}, error?, turns}`. Each turn: `{id, role: "you" \| "tandem", text, at, agent, model, tokens, cost, error, parts}` (parts: `connectors/opencode/lib/chat-parts.mjs`). A hub thread leaves out the /hub run itself. `prompts` are the permission prompts and questions of the session and its subagents, answered with the connector's `answer` action |
| `chat.list` | no | optional `hubs`, `all` | `{items}`: chats, hub messages that are not a capture or go, and continued sessions, newest activity first; with `all: true` also every other top-level session in the workspace (`from: "opencode"`); with `hubs: true`, the 12 newest hub threads |
| `chat.remove` | no | `session` | Stops listing it. The opencode session is kept |
| `chat.rename` | no | `session`, `title` | `{ok, title}`: renames it in Chat's list and (1.39.0) the opencode session's title |
| `chat.archive` | no | `session`, optional `archived` (false brings it back) | `{ok, archived}` (1.29.0). `chat.list` leaves archived chats out and counts them (`archived`); `chat.list {archived: true}` lists them |
| `chat.search` | no | `query` (2 letters or more), optional `all` | `{items: [{session, title, from, last, archived?, snippet}]}` (1.29.0): titles and messages, up to 30 |
| `chat.suggest` | no | `session` | `{text}` or `{text: null}` (1.29.0); `{off: true}` when Settings turned it off |
| `chat.attach` | yes | `data` (base64, up to 700,000 characters), then `id`; the first piece also `name`, `mime: "application/pdf"` | `{id, bytes}` (1.29.0). `chat.start` and `chat.send` take `attachments: [{id}]` |

Stop is the connector's `abort` action, and **opencode window** (`/tui`) its `terminal` action. Live answers (1.38.0): `chat.text` `{session, part, text}` and `chat.changed` `{session}`, for chats a page read in the last two minutes (Live answers above). Events for the Terminal, on `/api/events` as `connector` events: `term.out` `{id, at, data}` (at most 8,000 characters each; a page that sees `at` past what it has calls `term.read`), `term.exit` `{id, exitCode}` and `term.gone` `{id}`. The list lives in the data folder, `<dataDir>/chat/chats.json` (mode 0600, newest 100), so it stays with your data if Workshop is removed. Connector 1.18.0 copies it there once from `<Workshop home>/data/_connectors/opencode/chats.json` and keeps the old file. Each hub entry keeps its intent once `hub.result` reads the route (older entries: read from the request's `route.json`), so captures and go stay out of the list. The turns stay in opencode.

## opencode versions

Everything above is built on opencode 1.x's server API (`opencode serve`): `prompt_async` with `agent`, `model` and file parts (pictures as `data:` URLs), `/command`, `/shell`, `/revert`, `/unrevert`, `/summarize`, `/find/file`, `/agent` and `/provider`; the workbench adds `/session/:id/fork`, `/session/:id/message/:messageID`, `PATCH /session/:id` (the side chat's title) and the terminal API (`/pty`, `/pty/:id`, and its WebSocket `/pty/:id/connect` with `cursor`), checked against opencode 1.19.6. Files reads and writes the workspace itself, so it works with any opencode. The 2.x background service adapter reads the same things from its `/api` routes where they are known, and reads messages loosely; any 2.x route it does not have shows opencode's own error in the chat. It has no terminals, side chats or pictures yet: `chat.options` says so in `can` (`terminal`, `side`, `images`) and the workbench explains.
