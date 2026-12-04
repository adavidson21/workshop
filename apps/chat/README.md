# Chat

**Chat 6.0.0** (opencode connector 1.43.0) drops the rest of the opencode copies: `!` shell commands, the reasoning effort picker, `/fork` and Fork from here, `/status` with MCP servers, and the suggested next prompt (an extra model call after every answer). opencode does these itself; `/tui` opens it. `/status` now reaches opencode as a command (Tandem's `/status`). Chat no longer owns the `writing-feedback` collection.

**Chat 5.0.0** (opencode connector 1.42.0) is smaller on purpose. Gone: the workbench (Terminal, Files, Side chat, Second chat), Changes with Review code, and Rewrite a draft, with the connector's `term.*`, `files.*`, `chat.side`, `chat.changes` and `chat.review` actions and the vendored xterm.js. opencode and Claude's desktop app do those well and keep improving. Chat keeps the chat itself, the Hub, Quick answers, pictures and PDFs, archive and search. `/tui` opens a chat in opencode's own window.

**Chat 4.7.0** (opencode connector 1.41.0): the first answer after Workshop starts no longer comes in bursts. The connector warms opencode and the model up in the background when it connects, and loads a local model again when you open Chat after it sat idle (docs/chat.md, Warm up).

**Chat 4.6.0** (opencode connector 1.39.0) does what was left of opencode's own terminal. **Reasoning effort**: a picker beside the model, for a model that has levels (opencode's variants, such as low and high). **On each message**, on hover: **Copy**; on yours **Undo from here** (it and everything after it, with their file changes; its text comes back to the box); on an answer **Fork from here** (a new chat with everything up to there). New commands: `/fork` copies the chat, `/rename <name>` (a rename now shows in opencode too), `/copy` copies the whole chat as text, and `/status` lists opencode's MCP servers (with Connect and Disconnect), language servers and formatters. opencode's `/share` is left out on purpose: it publishes the chat on the web.

**Chat 4.5.0** (opencode connector 1.38.0) is faster where it counts on a local model. **Answers stream**: before, Chat showed nothing until opencode had stored the whole answer, so a reply a small model wrote in a minute appeared after a minute; now the text grows as the model writes it (the connector passes opencode's stream on as `chat.text` events) and the page updates in place, so a selection survives. **Quick answers**: a question in the Hub (ends with `?` or starts like one, or Capture's `?`) or the **Quick** agent in any chat gets an answer from your notes in one request: Workshop looks up the Notes notes, Settings' products and glossary and the repo map that fit, sends them with the question, and the agent has no tools. **Go deeper** under the answer asks an agent that reads code. With Tandem's `quick` agent (eng-agents Core 4.19.0) the whole request is about 1,900 characters instead of about 11,900.

**Chat 4.4.0**: a question from Capture's `?` (or `? ` typed in the Hub) goes to Tandem already routed, so it only answers (opencode connector 1.36.0). Rewrite waits up to 20 minutes for a local model (4 before).

**Chat 4.3.1**: "clean up this document" in the Hub opens Notes' Clean up on the open note (a rule, so it never goes to Tandem as a question; Notes 4.13.0).

**Chat 4.3.0** is back on the rail, after Bench (new people could not find it otherwise). In the Hub, the newest card sits next to the box, a question without Tandem says what works instead of repeating the box's notice, and capture dates read "Tue, Nov 24". The sidebar's empty state and the blocked-notifications button say plainly what they mean.

**Chat 3.0.0** leaves the rail (`rail: false`, Builds 5.1.0): fewer apps to pick from. It opens from a Builds card's Chat button (that run's conversation), from the palette (New chat, Rewrite a draft) and from Capture's ask. Its address, `#/chat`, still works.

opencode with a better screen. **Chat 2.0.0** works like the opencode TUI, so you can use it instead of opening opencode: pick any agent (Tab cycles them) and model, `/` for commands (yours and Tandem's), `@` for workspace files, `!` for a shell command, undo and redo, compact, and every opencode session in the workspace under **All sessions**. Tool calls, diffs, thinking and to-dos show in the thread, and permission prompts are answered right there. opencode's own permission settings decide what an agent may do, as in the terminal. Since **Chat 2.2.0** there is no separate AI switch: Chat works whenever the opencode connector is on (turn the connector off in Settings to stop it). Contract: [docs/chat.md](../../docs/chat.md).

The **Hub** agent (first in New chat's list) is the one box that asks Tandem or captures a task, receipt or note in plain words: a capture comes back as rows to accept, a place opens the app, and anything else becomes a chat. `b <text>` sends the text straight to Builds' agents and starts it (Build with Tandem, Chat 4.4.1). A hub thread's follow-ups go to Tandem's read-only `chat` agent unless you pick another.

**Chat 1.0.0** moves Builds' Chat tab and the hub into their own app on the rail (Builds 4.8.0). Contracts: [docs/chat.md](../../docs/chat.md) and [docs/hub.md](../../docs/hub.md). Captures go to this app's own `handoffs` collection; Tasks, People, Notes, Roadmaps and Builds add them when they next load ([docs/handoffs.md](../../docs/handoffs.md)). When opencode asks you something in a chat, answer it in the chat (Builds' Inbox lists it too).

**Chat 1.1.0** adds **Rewrite a draft** (moved from Settings, Writing): paste a draft, pick the audience and reader, get one version in your voice, then say Sent as is, I changed it or Didn't use. Your samples, style guide and rules stay in Settings, Writing; your answers go to this app's `writing-feedback` collection and Settings learns from them ([docs/writing.md](../../docs/writing.md)).

**Chat 2.2.0** makes Rewrite a draft part of New chat instead of a screen of its own: pick **Rewrite** in the composer's agent picker (after Hub; Tab cycles to it), or use the Rewrite a draft command or `#/chat/rewrite`. Your drafts and their rewrites show as turns, For and Reader sit in the composer's bar, and each rewrite has its own Copy and feedback. New chat goes back to chatting.

**Chat 2.3.0** is a cleaner page. The sidebar is New chat, search with an **All** toggle (every opencode session), and the list. Under the last answer, one **Start work...** button opens the flow cards and Save as note. Your messages name the agent only when it changed. Hub uses the same composer at the bottom as every agent (Tab cycles out of it), with its captures just above the box. The key hints show only in New chat.

**Chat 4.0.0** adds the workspace basics Claude's desktop app keeps beside a conversation, in a **workbench** panel next to the chat (the three buttons at the right of the header, or Ctrl+` for the terminal): a real **Terminal** in the workspace (opencode runs the shells; up to four, kept while the page is closed), **Files** to browse and edit the workspace (Monaco; saves never overwrite a change an agent made since you opened the file), and **Side chats** that copy the chat so far and ask there, so nothing is added to it. Paste or drop **pictures** into a message. Tool calls that read or changed a file have an **Open** button that shows it in Files. opencode's own terminal window is `/tui`. Contract: [docs/chat.md](../../docs/chat.md), The workbench.

**Chat 4.1.0** (connector 1.29.0) adds a context meter in the composer, a suggested next prompt (Right arrow takes it), **Changes** (what the chat changed, with line comments sent back as one message) and a **Second chat** beside the first in the workbench, **Archive**, search in what was said, and PDF attachments (paperclip, paste or drop). See [docs/chat.md](../../docs/chat.md), Chat 4.1.0.

**Chat 4.2.0** (connector 1.30.0) adds **Review code** in Changes (a read-only agent's findings at their lines, with Fix this and Fix all), alerts and a dot when a chat finishes or needs you while you look elsewhere, a **Needs you** group at the top of the list, and keys for several chats: Alt+N, Alt+Up and Alt+Down, Alt+J. See [docs/chat.md](../../docs/chat.md).

The top bar's **Capture** is the quick add (rules only, no AI); Chat is where you ask.

## Routes

- `#/chat`: New chat
- `#/chat/hub/<text>`: ask or capture `<text>` (Capture's "ask" and Builds' old `hub/<text>` route land here)
- `#/chat/rewrite`: New chat on Rewrite
- `#/chat/<session>` or `#/chat/chat/<session>`: one chat, or any opencode session in the workspace

## Tests

```
node --test "apps/chat/test/*.test.mjs"
```
