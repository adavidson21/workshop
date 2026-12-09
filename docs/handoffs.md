# Handoffs

A handoff is one app offering an item to another app, which the person then accepts or dismisses there. Example: Tasks' Wrap up offers today's finished tasks to People (app id `people`, formerly Rapport) as possible receipts.

A handoff can also carry something the person already accepted where they typed it (an **accepted** offer). Example: a capture from the top bar's quick capture or Builds' hub ([hub.md](hub.md)). The receiver adds it the next time it loads, without asking again.

Apps can read each other's collections but never write them ([sdk.md](sdk.md), Data). Handoffs keep that rule: the sender writes to its own collection, and the receiver reads it and keeps its own record of what it handled.

Version: `handoffs` collections are version 1.

## The collection

The sender keeps one collection named `handoffs`, so its schema is `<sender app id>.handoffs` (for example `tasks.handoffs`), in the usual envelope ([data-format.md](data-format.md)). Each item is one offer. Schema: [schemas/handoff-item.schema.json](schemas/handoff-item.schema.json). Example: [examples/handoff-item.receipt.json](examples/handoff-item.receipt.json).

```json
{
  "id": "h_t_k2f9_2026-11-03",
  "updatedAt": 1793736000000,
  "to": "people",
  "date": "2026-11-03",
  "createdAt": "2026-11-03T21:40:00.000Z",
  "text": "Shipped the onboarding guide for the new pipeline",
  "payload": {"kind": "win", "impact": 2},
  "source": {"app": "tasks", "id": "t_k2f9"}
}
```

| Field | Meaning |
| --- | --- |
| `id` | Unique in the collection. A sender that offers the same thing again reuses the id, so the receiver never sees it twice. |
| `to` | The receiving app's id. Receivers ignore items addressed to other apps. |
| `date` | The day the item is about (`YYYY-MM-DD`). |
| `createdAt` | When it was offered (ISO time). |
| `text` | What the person would see and edit, up to 2000 characters. |
| `payload` | Optional. Extra fields in a shape the receiver documents (see Receivers below). Receivers ignore fields they do not know. |
| `source` | Where it came from: the sender's app id and, optionally, the id of its own record. |
| `accepted` | Optional. `true` when the person already accepted this item in the sender's own screen, by a click or Enter on that item (rule 4). Missing or `false` means an ordinary offer. |

## Rules

1. **The sender owns the offer.** It may change `text` or `payload` until the receiver handles it, and may delete old offers (a tombstone, as usual). Senders keep at most 60 days of offers.
2. **The receiver owns the decision.** It records each handled id (accepted or dismissed) in its own data, and never writes the sender's collection.
3. **Read like any other app's data.** Check `schema` and `version`; an unknown version is unreadable, not empty ([data-format.md](data-format.md), Migrations). A missing collection means no offers.
4. **Nothing happens without the person.** A receiver shows offers and waits for a click. It never accepts them on its own. The one exception is an offer with `accepted: true`: the person accepted it in the sender, so a receiver that lists the offer's `payload.kind` as accepted-ready (Receivers below) adds it when it next loads and records it as handled, like an accept. A sender sets `accepted` only from the person's own click or Enter on that item, never on its own. A receiver that does not handle accepted offers for that kind shows it as an ordinary offer.
5. **Same data folder only.** Handoffs work where both apps share a backend, such as inside Workshop. An app on its own site with browser storage simply sees no offers.
6. **Undo before pickup only.** Until the receiver handles an accepted offer, the sender may withdraw it (a tombstone, rule 1). After that the record belongs to the receiver; the person changes or removes it there.

## Receivers

| Receiver | Accepts from | `payload` |
| --- | --- | --- |
| `people` (People) | any app; accepted-ready for every kind | `kind`: `win`, `feedback`, `growth`, `concern` or `note` (default `win`); `impact`: 0 to 3 (default 0); `about`: `me` (default), `up` or a person id from the people directory ([people.md](people.md)); an id that is not a report or the manager is treated as `me`. The receipt's date is the offer's `date`, its text the offer's `text`. |
| `tasks` (Tasks) | any app; accepted-ready for `task` | `kind`: `task`. Adds a task like Tasks' Quick add: `title` (1 to 300 characters; the offer's `text` is the fallback), optional `list` (a list name, matched without case; otherwise Tasks' default list), `who` (people and group ids from the directory, up to 10; ids the directory does not have are dropped), `waiting` (`true` for "waiting on"), `due` (`YYYY-MM-DD`), `urgent` (`true`), `value` (1 to 4), `effort` (`XS` to `XL`), `notes`. A task picked up with `waiting: true` gets a follow-up date (`nudgeOn`) from Tasks' working days and follow-up setting, as when you delegate in Tasks; senders do not send one. Text is never parsed as Quick add syntax. |
| `tasks` (Tasks) | `builds`; accepted-ready for `done` | `kind`: `done` (Tasks 13.7.0, Builds 9.4.0). A to-do ticked off in Agents' My list: `task` (the Tasks task id). Tasks marks it done when it loads; a task that is gone or already done just counts as handled. |
| `tasks` (Tasks) | any app | `kind`: `every-sprint`. `title` (1 to 300 characters; the offer's `text` is the fallback), `dueDay` (1 to 60) or `last: true`, optional `planKind` (a Day view block kind), `value` (1 to 4), `effort` (`XS` to `XL`), `notes`. Accepting adds an every-sprint task in the Day view's settings. An offer whose `source.id` matches one already accepted updates that item instead of adding another. `date` is the day it was offered. |
| `notes` | any app; accepted-ready for `note` | `kind`: `note`. From `home`: adds the offer's `text` as a bullet in the pinned Quick Notes note (`quick-notes.md`), newest first under a `## YYYY-MM-DD` heading for the offer's `date`. From any other app: adds a note in Notes' `inbox/` folder, `title` (1 to 120 characters; the first line of the offer's `text` is the fallback) and the offer's `text` as its body. With `folder` (one of the folders in Notes' `targets` card), from any sender: a new note in that folder instead; a folder that is gone by then falls back as above. With `daily` (`YYYY-MM-DD`), from any sender: goes into that day's note (`daily/<day>.md`, made from the daily template if needed) instead. Then `section` (a heading, up to 60 characters) with `lines` (up to 20 strings) writes a `## <section>` of bullets, which a later offer with the same `section` replaces only while it is unchanged (otherwise Notes adds `## <section> (2)`); without them, the offer's `text` goes under the note's `## Notes` heading. |
| `roadmaps` (Roadmaps) | `home`, `builds`; accepted-ready for `idea` | `kind`: `idea`. A feature, bug or other thought for a roadmap; the offer's `text` is the idea (first line its title, the rest its description). Optional `map`: a roadmap id from Roadmaps' `index` (and `mapTitle`, its name, for display); the idea becomes an unscheduled item in that roadmap. Without one, or with a roadmap Roadmaps does not have, it waits on Roadmaps' Pending assignment list until it is assigned. |
| `builds` (Builds) | `builds` itself (Builds' runs half, Builds 4.0.0; `agents` before); accepted-ready for `work` | `kind`: `work`. A run the person started in Builds (Start work, or Start work from this on a spike's page), so Builds' board tracks it from start to resolved. `title` (1 to 300 characters; the offer's `text` is the fallback), `lane` (`feature` or `bug`), `folder` (the run's `.work` folder, for local work) and/or `ado` (the ADO work item id, for an ADO start, whose folder does not exist yet), optional `id` (the run's local id, like `L3`), `description`, `project` (a Dispatch project id) and `from` (the spike folder it started from). Builds links it to the card with the same `folder` or `ado`, moving that card to Building, or adds a card in Building. An offer with neither `folder` nor `ado` is ignored. Builds records handled offers by sender and id in its items' `meta.handled`. |
| `builds` (Builds) | `home`, `builds` itself (Builds' hub; `agents` before 4.0.0); accepted-ready for `request` | `kind`: `request`. A request captured with `s <text>`, `s #<id> <note>` or a line starting with `#<id>` ([hub.md](hub.md), Captures). Optional `ado` (an ADO work item id, 1 to 10 digits) and `note` (up to 4000 characters; the offer's `text` is the fallback for a request with no `ado`). With `ado`: the card with that ADO item gets the note (added to its description) and a history line; with no such card, a card in New linked to the item, its title filled from ADO when Builds next reads it. Without `ado`: a request card in New, titled from the first line of the text. Builds records handled offers in `meta.handled`, as for `work`. |
| `builds` (Builds) | `tasks`; accepted-ready for `agent-run` | `kind`: `agent-run` (Tasks 13.4.0, Builds 8.6.0). A task, or a part of one, sent to the agents without leaving Tasks (Card sort's G, Quick add's Ctrl+Enter). `task` (the Tasks task id), `text` (what the drop box gets, line breaks kept; the offer's `text` is the fallback), `part` (a short label). Builds starts it as its drop box would, its kind guessed, and links the run to the task. It records each handled id as `sendId` in its `task-runs` collection, claiming it before the start so a second Builds window never starts it again. Offers older than a day are not started. |
| `builds` (Builds) | `roadmaps`, read when Roadmaps opens Builds at `roadmaps/<map>/<item>` | `kind`: `roadmap-item`. A roadmap item the person sent with Roadmaps' **Work item** button (Roadmaps 1.15.0). `map` and `item` (the roadmap and item ids), `title` (1 to 300 characters; the offer's `text` is the fallback), `notes` (up to 4000 characters), `level` (`epic`, `feature` or `story`, from the item's nesting), optional `ado` (`{id, rev, type, url, connection, state}`, the item's ADO link). Roadmaps then opens Builds at `roadmaps/<map>/<item>`; Builds opens the card it already has for that roadmap item, or makes one from the offer. Builds never reads Roadmaps' roadmaps, and does not pick these offers up on its own. |

## Senders

A receiver finds its senders from the manifests: every app whose `handoffs.sends` lists the receiver's id ([app-manifest.md](app-manifest.md), `ws.apps.list()` in [sdk.md](sdk.md)). A receiver may add retired senders it still reads (People reads `oneonones`). Outside Workshop's site there is no app list and no shared data folder, so there are no offers (rule 5).

| Sender | Offers |
| --- | --- |
| `tasks` (Tasks) | Accepted `agent-run` to Builds from Card sort's G and Quick add's Ctrl+Enter, id `a_<send id>`, `source.id` the task id, kept 2 days. People from Wrap up, and the day's wrap-up to Notes: an accepted `note` with `daily`, `section: 'Wrap-up'` and `lines` (done, left off, tomorrow, the day's counts), id `w_<day>_<time>`, `source.id` `wrap`. A later wrap-up the same day replaces the offer. |
| `people` (People) | From a 1:1's **Wrap up** (Log follow-ups until People 5.0.0), one click per note: each ticked follow-up as an accepted `task` to Tasks. A line for the person met is delegated to them: `who` (their directory id, left out when they are not in the directory) and `waiting: true`, with no `nudgeOn` (Tasks gives every waiting task it picks up a follow-up date from its own working days). A line for you is a plain task. `notes` says which 1:1 it came from. Ids are `h_<person folder>-<day>_<hash of the line>`, so a line is sent once however often the note is wrapped up; `source.id` is the note's path. Offers are kept 60 days. |
| `oneonones` (1:1s, retired) | Wins to People. 1:1s is part of People since 2.0.0 and writes no offers; People still reads offers left in `oneonones.handoffs` until they are handled. |
| `home` | Accepted captures from quick capture ([hub.md](hub.md)) to Tasks, People, Notes, Roadmaps and Builds (`request`). |
| `builds` (Builds' runs half; `agents`, Dispatch, until Builds 4.0.0) | Accepted captures from the hub ([hub.md](hub.md)) to Tasks, People, Notes, Roadmaps and Builds itself (`request`). Accepted `work` to Builds itself from the Start click (Start work's Describe it and ADO work item, not Investigate), id `h_work_<folder>` or `h_work_ado-<id>`, `source.id` the folder or `ado-<id>`. They share Builds' `handoffs` collection (`builds.handoffs`) with the board half's offers. Offers in the old `agents` collection are not read any more. |
| `notes` (Notes) | From a note's side panel, one click per line: an open `- [ ]` action item as an accepted `task` to Tasks (`who`: the line's `@people`), a line tagged `#win`, `#feedback`, `#growth` or `#concern` as an ordinary offer of that kind to People, one per direct report the line names (`about`: their id), or one with no `about` when it names none. `text` has each `@handle` replaced by the person's name. Ids are `n-<kind>-<hash of the note path, text and person>`, so a line is never offered twice; `source.id` is the note's path. |
| `roadmaps` (Roadmaps) | An accepted `roadmap-item` to Builds from the Work item button in a roadmap item's panel, id `h_<map>_<item>_slate` (sending again replaces it), Roadmaps 1.15.0. |

## Saying where it went

Anything that leaves the app you are in, a handoff or work sent to opencode, tells you where it landed and gives you one click to get there. Apps use `shared/sent.js`:

- **One name per place.** Builds shows as the **Agents** tab of Tasks, so copy says "Agents" (`placeName('builds')`). Without Tasks, Builds is on the rail and copy says "Builds".
- **The toast says where, and has a button there.** `sentToast(ws, {app, path, what})` shows "Sent to Agents: Fix the login timeout." with **Open Agents**. It uses the toast's `action.open` ([sdk.md](sdk.md)), so the shell goes straight there. These toasts stay 8 seconds.
- **Coming back.** Work sent from a task says "Started from your task" in Agents, with **Back to task**; the task shows the run's progress in its Agents section.
- **Results that come back to where you started stay there.** Notes' Clean up, People's draft and tidy, Settings' Writing voice and Bench evals land in the app you started them from. If you moved on while one ran, the toast takes you back.

## What each send runs in opencode

Every send runs in opencode on your computer, in the workspace folder (the connector's `workspace` setting), with opencode's own config, providers, MCP servers, `AGENTS.md` and skills. So it acts like running `opencode` in a terminal in that folder, with these differences on purpose:

| Where you send from | What runs | Like opencode in a terminal? |
| --- | --- | --- |
| Chat, Default agent or any agent you pick | Your message, that agent | Yes: full tools, so skills are used when they fit |
| Chat, a slash command | That command | Yes |
| Agents (Builds) drop box, Start, Approve, Send back, Publish; Tasks' Send to agents and Start as feature or bug; Chat's hub act; Settings' Onboard, Add regression tests, Draft from sources, repo guide | A Tandem command (`/start`, `/spike`, `/do-task`...) | Yes, as if you typed that command. Model: Agents' run model when set, else opencode's |
| Chat, Hub (a question) or Quick | One model call with your notes, tools off | No: no tools, so no skills. **Go deeper** asks again with tools |
| Chat, Rewrite; Settings, Writing voice; Notes, Clean up | One prompt to the read-only `plan` agent (Clean up: tools off) | No, by design: a draft cannot make the agent edit files |
| People, Draft and Wrap up's read | Tandem's `/one-on-one` and `people-prep` agent | Yes, that command and agent |
| Tasks, PR reviews | Tandem's `/pr-review` | Yes |

Skills and `AGENTS.md` inside one repo folder (below the workspace) load the way they do when you start opencode in the workspace folder, not in that repo.

