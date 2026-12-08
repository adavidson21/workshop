# Tasks

**13.7.0: Tasks is a tab of Agents (Ledger review 1A).** Agents (Builds) is the rail item and Tasks its tab, so nothing here changes but where you open it. Agents' My list ticks a to-do off with an accepted `done` handoff (`payload.task`, the task id), which Tasks marks done when it loads (offers-model.js acceptedDones).

**13.6.0: the task drawer leads with status (from the 2026-12-07 UX review, picks 3B and 1B).** Under the title, one line of pills says what the task is: value, effort, due, Today, people, list and product. Click one to change it right there. Then notes, then the task's agent run as a live panel: where it is ("Build, 3 of 6, 4 min"), its steps, a **Right now** box with what the agent is doing (read from opencode every 2.5 s while it works, `run-panel.js`), and Answer, Stop, Pause or Resume. No run yet: one **Send to agents** button, or **send a part**. First step, Flags, Repeat and the task's numbers are under **More** (Start focus stays in view), which stays as you left it. Builds 8.7.0 sends the steps, session and Pause or Resume command on its `tasks` card.

**13.5.0: a calmer layout (from the 2026-12-07 UX review).** Inside Workshop the Tasks sidebar is gone: Today, All, Done (and Handed off, only once you have handed something off) are tabs along the top, with Sync, Azure DevOps and Settings at the right. Today gives the wider column to your list and stacks Inbox over the ranking on the left; the separate Agents card is replaced by one quiet "Other agent work" row near the bottom, and a row's chip names the gate a run waits at (Publish, Review root cause). This week and All tasks are one view, **All**, with Ranked, Matrix and List lenses. Plan the day is now a **List / Day plan** switch at the top of Today.

**13.4.0: fewer steps (from the 2026-12-07 UX review).** Card sort has **G**, Send to Agents: the task is sorted Medium (unless it has a value) and goes to the agents without leaving the sheet. Quick add's **Ctrl+Enter** (Cmd+Enter) adds the task to Today and sends it the same way. Both write an accepted `agent-run` handoff to Builds (`focus.js` queueAgentRun, `focus-model.js` offerAgentRun); the row shows Sending, then the run's step, as Builds picks it up. Done's weekly recap lists **Agent work this week** (Builds' `done-week` card), and Copy recap includes it. Wrap up reads as ticks: a pick for tomorrow offers **Add a first step** instead of an open field, and a done task's receipt text and kind show only once it is ticked.

**13.2.0:** a task an AI app added through Workshop's manager tools (`from.app` is `claude` or `opencode`, docs/manager-mcp.md) shows an "Added by Claude" mark on its row.

Tasks (app id `tasks`; formerly Docket, and Prioritizer before that) is an app in [Workshop](https://github.com/adavidson21/workshop) (`apps/tasks/`, moved from adavidson21/docket on Nov 11, 2026). Open it from the rail, or in its own window with **Pop out**. With Workshop's agent running, the board is files on your computer that other apps read through Tasks' summary. The Android app was retired in 10.0.0.

A calm, keyboard-first task app for deciding what to work on. Add a task once and it shows up everywhere.

**12.3.0: your tasks show.** **Personal tasks** is on by default: with it off, every task a new person added (in the tour, from Get started, Chat or Notes) was hidden. Turning it off still gives the agent queue view. Inside Workshop the first-run tour no longer opens by itself, since Needs you opens with Get started on a first visit and the two covered each other; **Take the tour** on the empty board (or **?**) opens it. The empty Today card no longer repeats the board's Add a task and Take the tour buttons.

**12.2.0: nothing about ADO while it is off.** With the Azure DevOps connector off, Tasks names it nowhere: the sync button and its sheet speak of work items (or GitHub), ADO items' chips, links and In Builds lines are hidden, and pasting an ADO link is plain text. The palette command is now **Sync work items** (`shared/ado.js`).

**12.0.0: the agent queue.** Inside Workshop, Tasks is the queue of what Tandem's builds need from you, plus PR reviews (Workshop project doc `claude/workshop-vision-v2.md`). **Agents** on top of Today lists Builds' `agents` card: answer Tandem, teach a gap, approve a plan, publish a PR; click one to open it in Builds. Tasks stores nothing for them. **Personal tasks** is a switch under Tasks in Workshop Settings, Apps, off by default: off, only PR reviews show and your own tasks are hidden, never deleted (a line on Today says how many); on, everything shows as before. On Tasks' own site there is no switch and everything shows. `js/agent-queue.js`.

**11.2.0 (Workshop UX v1).** A **Products** filter in the list menu (under the page title) shows one product's tasks: the ones whose Product is set to it. **Week size** can follow your focus hours: pick **My focus hours**, and the week is your focus hours in Settings divided by hours per point (1 by default).

**Its own look** (Tasks 8.1.0): Tasks is the first Workshop app with a look of its own, as a trial for the rest. Burgundy is the brand color; Schibsted Grotesk sets headings and Atkinson Hyperlegible Next everything you read, with Schibsted's figures so times and numbers read clean (both OFL, self-hosted). Today's column is the one raised white sheet on its page, the running task is a merlot band on Tasks' own site (inside Workshop it is in Workshop's top bar), and labels are in sentence case. Since Workshop 6.46.0 the colors and fonts are Workshop's own (`shared/themes.css` and `shared/fonts/fonts.css`), shared by every app; Tasks keeps burgundy, the brand color, and each other app has a color of its own. Tasks keeps one local choice in `app.css`: no mono face. Product vision and plan: Workshop project docs `claude/docket-vision.md` and `claude/docket-redesign-v1-plan.md`.

## First run

A brand new board (no tasks) opens a short tour: where your board is saved, adding your first tasks (with the tags, or **Load sample tasks** into a "Samples" list you can delete in one go), how Tasks decides, and two optional steps: your sprint and example Day templates (or **I don't work in sprints**, for weekday templates), then every-sprint tasks like Sprint planning, Backlog refinement and Release. Every step can be skipped, and closing it counts as skipping. It shows once per board (the date is saved as `meta.onboarded` in `tasks.settings`), never on a board that already has tasks, and any time from the keyboard help (`?`, **Show the tour**) or the empty-board buttons.

## How it decides

Each task gets three inputs, usually set in Today's To sort column in a few seconds:

- **Value:** Trivial, Low, Medium, High (1 to 4).
- **Effort:** XS, S, M, L, XL, worth 1, 2, 3, 5 and 8 points.
- **Due date:** optional. Without one, a task gets an implied due date from its age: 2 days for High value, 4 for Medium, 7 for Low, 14 for Trivial.

Everything else is derived, so the views can't disagree:

- **Eisenhower:** important means Medium or High value; urgent means due within 3 days, overdue, or flagged urgent.
- **Score:** (value + urgency) / effort points, shown next to each task.

Your manual rank always has the final say. **Suggest order** previews a score-based order before you accept it.

## Views

Three places in the sidebar (Tasks 10.5.0): **Today**, **People** and **Done**. This week is Today at a wider range (the toggle in its header), and the Day view is Today's plan for a date; neither is a place of its own.

- **Today:** where the day happens (Tasks 7.0.0, places and addresses in 8.0.0, named for its day in 9.0.0). The page is titled with the day ("Wednesday") and its date, with your sprint and the list filter as pills under it. The arrows beside **Today** open the plan for the working day before or after, **Plan the day** opens today's plan, and **Wrap up** ends the day. Work moves left to right. To sort and Up next get room for their titles; drag Today's left edge to make it wider or narrower (arrow keys on the edge work too, double-click resets; kept per browser, Tasks 9.1.0):
  - **To sort** (the Inbox before Tasks 9.0.0): new tasks, and work that came back from someone (**Got it back**), marked **Came back**. Each is one row, sorted with one key: `1` to `4` sets the value and sends it to Up next (effort is M when it has none; change it any time), `T` puts it on Today, `A` hands it off, `0` is won't do. Pointing at a row shows the same 1 to 4 buttons. `Enter` or a click opens the task in the drawer, like any other task, with the same 1 to 4 sort buttons on top. New work items from ADO are one row at the top, **Review** to add or skip them. Stale tasks don't come back here (see This week).
    - **Card sort** (Tasks 9.1.0, renamed in 10.4.0; the link on To sort, `O`, or the palette): one task at a time, big, with every answer one key: `1` (High) to `4` (Trivial) how much it matters (effort M, or pick a size first with `[` and `]` or a click), `T` on Today, `A` hand off (pick a person, `1` to `9`, or type), `0` won't do, `S` or `Space` skip, `Backspace` back to the one before (answer again to change it). It walks the tasks that were in To sort when it opened; `Esc` stops, and everything sorted stays sorted.
  - **Up next:** the top 5 of your ranking that are not on Today, then **Show all**. Rows show the title, due date and signals only. PR reviews that don't block you are one **Reviews** line under it.
  - **Today:** **Reviews** first: PRs blocked on you, pinned every day. With a Day plan, your tasks are grouped under today's blocks (the one on now is marked, past ones fold when they're done), then **Not scheduled** for tasks on Today with no block. Without one, your short list (3 to 5 works best). Then **Waiting on others** by person, follow-ups due first, with **Nudged** and **Got it back**.
  - **One today:** a task in today's block is on Today; taking it off Today takes it out of its block, and unplanning it in the Day view keeps it on Today as not scheduled. Unfinished tasks from the last working day show as one **left from before** banner: **Keep** puts them on Today, in the same kind of block.
  - **This week** (Tasks 10.5.0: the **Today | This week** toggle in Today's header, **Plan the week** on Up next, or `4`; address `plan-week` or `week`): the same page at a wider range, so you sort and rank without switching tabs. Everything open, ranked, with the weekly capacity line, value, effort and score, **Suggest an order**, and two lenses: **Ranked** and **Matrix** (the Eisenhower matrix: do first, schedule, hand off; Value / Effort was retired in 9.0.0 and its old links open the matrix); To sort and Today fold to slim rails (still drop targets). **Stale** filters to tasks untouched for twice their implied window (4, 8, 14 or 28 days): do them, date them or won't do them. **Today** on the toggle goes back.
  - Drag between columns: Up next to Today picks a task, onto a block on Today plans it there, Today back to Up next unpicks it. A task dragged out of To sort gets Medium and M if it has no value or effort.
  - In half a screen To sort is a bar above the columns (**Sort** opens it over the page), Today keeps the width and Up next sits beside it; on a phone the columns stack, Today first.
  - On Today, a new task from `N` lands in To sort; added while the Today column has focus, it goes straight onto Today.
- **People:** hand-off review. On the left, **Unassigned**: open tasks with no one on them, with a filter. Drag one onto a person's card to hand it off to them, or select it and press `A`; dragging a task off a card into Unassigned takes them off it. On the right, one card per person or group with something open, plus your team: "Waiting on them" (oldest follow-up first, with Nudged and Got it back), "To discuss or do" (handy as a 1:1 agenda), and "Through @leadership" for what is assigned to a group they are in, so what is waiting on John includes what is waiting on @leadership. Each card shows open tasks, the effort points you handed them that are still open, and follow-ups due; cards with follow-ups due come first. **Everyone** and **My team** filter the cards. A report's or your manager's menu has **Open in People** (inside Workshop). People and groups come from Workshop's people directory (the People app), so a name is typed once everywhere. A new `@name` becomes a contact (another team, a vendor). Everyone else in the directory is one click away under the cards.
- **Done:** a weekly recap you can copy into a status update, with how your work split across quadrants, plus finished and won't-do tasks.
- **The plan for a day** (the Day view): time blocks for today (or any day), built from your sprint. Slot tasks into blocks, and rearrange when the day goes sideways. Open it with **Plan the day**, the day arrows on Today, or `2`; it is titled with its day, and **Today** goes back. See below.

The sidebar has the three places, **Today** with the count to sort. At its foot, **Settings** has Day and sprint, Row fields, Azure DevOps, and Files and backups; the folder and sync icons beside it also show when saving or ADO needs you.

**One place for each kind of thing** (Tasks 8.0.0): places are in the sidebar; a task always opens in the drawer on the right, and the drawer closes when you go to another place; settings open as sheets; small menus (hand off, list, scope) open where you click.

**Addresses** (Tasks 8.0.0): the address always says where you are, so Back and Forward move between places, a refresh keeps you there, and a bookmark opens the same view. Inside Workshop it is `#/tasks/<place>` (or `#/docket/<place>`); on Tasks' own site, `#/<place>`. Places: `today`, `inbox` (Today with To sort focused), `plan-week` (or `week`), `plan-week/eisenhower`, `day/today` or `day/<yyyy-mm-dd>`, `people`, `done`, `task/<id>` (opens the task over the place you are in), and `shutdown` (opens Wrap up). Opening a task, stepping a day or changing a lens changes the address without a new Back step. Old links (`triage`, `prioritize`, `list`, `eisenhower`, `value-effort`, `ranked`) still work.

**Lists** (All lists, a list, or a section) filter every view. They live in the list pill under each page's title (Tasks 9.0.0; the sidebar no longer lists them): pick one, open a list's options (rename, add a section, delete) with its `...`, or **New list**. All lists shows once you have more than one. The same menu has the **Pull requests** filter once PR reviews sync (see [Pull requests to review](#pull-requests-to-review)).

## Day: time blocks by sprint day (or by weekday)

Plan a day as a list of blocks (Deep focus, Meetings, Admin, and so on) and slot real tasks into them. Open it with **Plan the day** on Today (shortcut `2`), or the day arrows for another day.

**Sprint (once):** the first time, Day asks for the start date of any sprint, past or future, and the length (2 weeks by default). Sprints repeat from that date, so "every other Wednesday" is a start date on a Wednesday. The gear button has the rest: workdays (Monday to Friday by default), holidays, and a rough day start and end.

**Use sprints (on by default):** don't work in sprints? Click **Skip, I don't use sprints** on that first screen, pick **I don't work in sprints** in the tour, or turn off **Use sprints** at the top of the gear's settings. Inside Workshop it is also a switch under Tasks on Settings' **Apps** tab (Workshop's [app settings](https://github.com/adavidson21/workshop/blob/main/docs/app-settings.md)), and the two stay in step. With sprints off:

- Templates are for weekdays instead of sprint days (Monday to Thursday, say, and a separate Friday). Each template keeps its sprint days too, so turning sprints back on picks up where you left off.
- The header shows Workday, Day off or Holiday instead of the sprint and day number. Workdays, holidays and the day start and end work the same.
- Every-sprint tasks are paused: none are made, and they stay in settings until sprints are back on. Every day, every workday and weekly repeats keep working.

- **Sprint day N** is the Nth working day of the sprint. Weekends and holidays show as off and take no number, so a sprint with a holiday has 9 days. Dates before the start date work too.
- **Sprint id** is `<year>-<n>`: the nth sprint that starts in that calendar year, counted from the start date. The header says, for example, "Sprint 2026-22, day 3 of 10".

**Templates:** a template is an ordered list of blocks for some sprint days (`2-8`, or `1, 3, 5`), or for **Last day**, which always matches the final working day of a sprint, even when a holiday shortens it. A Last day template wins over a numbered one on that day, so "days 2 to 10" and "Last day" never collide. Two numbered templates on the same day, or two Last day templates, show an error in settings and can't be saved. A day no template covers starts empty. Each block has a name, a kind (free text like focus or meetings), a color, and optionally a rough start time, a length in minutes, and a capacity in effort points (the same points as tasks: XS 1 to XL 8). Times are labels, never a grid, and show on a 12-hour clock (9:30 AM). Type them however you like: `9:30a`, `930`, `9pm` or `21:00`; without AM or PM, 1 to 6 means afternoon (`1:30` is 1:30 PM). Starting a sprint can add three example templates (Planning day, Sprint day, Last day) to edit; turning sprints off adds two weekday ones (Workday, and the last workday of the week) when you have none.

**Where to edit templates:** the gear at the top right of the Day view (**Sprint and templates**), or **Edit templates** under the blocks. A recurring meeting fits best as a timed block in a template (Kind `meetings`, Around 9:30 AM, 15 minutes), so every matching day has it.

**Add meetings** (Tasks 10.4.0; the button in the Day view's header, **This day**, or `M`): for one day's meetings, with no calendar connection. Type or paste one per line, like `10:00 1:1 Brandon 30m`, `9:30am Standup 15 min` or `2pm-3pm Sprint review` (no length means 30 minutes), or pick an `.ics` file exported from your calendar or saved from an invite. The file is read in the browser only: timed events on that date become blocks (daily and weekly repeats, `EXDATE` and `UNTIL` are honored; all-day and cancelled events are skipped). Each meeting is a `meetings` block in lavender, placed before the first timed block that starts later. One already there with the same name and time is skipped, so adding the same file twice adds nothing. Undo works as for any Day change.


**Planning a day:**

- Each date starts as a copy of its template. Changes are for that date only; the template never changes from the Day view. **Reset to template** (in **This day**, or under the blocks) drops the date's changes, after a confirm.
- **Not planned** lists your open tasks in rank order, filtered by the list or section you picked (the scope above the title), with a **Today list** filter for your short list.
- Slot a task by dragging it into a block, by selecting it and pressing `P` then the block's number, with its arrow button (on touch), or from its details: **Plan for** a date and block. Drag it back to Not planned, or use **Back to the tray**, to unplan it.
- In a block, tasks keep their rank order until you move one (`Alt+Up`/`Alt+Down`, or its menu); that order is saved for the day.
- A block over its capacity shows a warning. It doesn't stop you.
- Done tasks stay in their block, crossed out. Deleted tasks drop out.
- The block on now (by its rough time) is highlighted on today, with the next one marked when nothing is on.

**Rearranging, for chaotic days:**

- Reorder blocks by dragging their headers, or `Alt+Up`/`Alt+Down` on a header. Add, edit (rename, recolor, kind, time, capacity) or remove a block for this day only from its menu or **This day**.
- **Lost this block** marks a block gone for today. Its unfinished tasks go to the next open block today (the default), or to the next working day's first block of the same kind (its first block if none matches). With nowhere to go, they go back to Not planned. **Restore** brings the block back.
- **Shift the rest of the day** moves the rough times of the remaining blocks by 15, 30 or 60 minutes, back 15, or any amount. From a block's menu it shifts that block and the ones after it.
- **Undo and redo** (`Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y`, or the arrows in the header) cover every change to a day, per window, up to 50 steps. Completing a task is not part of it; click the check again to reopen.
- **Carry over:** opening a working day shows unfinished tasks planned on the previous working day (skipping weekends and holidays). **Same blocks today** puts each in today's block with the same name, then the same kind, then the first open block. **Put in the tray** lists them first under Not planned.

**Repeating tasks (every day or week):** for things like checking logs every morning, open a task and set **Repeat** to Every workday, Every day or every week on that weekday, with an optional time (shown on the task, like 9:15 AM). Each matching day, a fresh copy is added that morning, due that day and on your Today list, so you check it off daily; the task you set it on counts as today's. Every workday uses your sprint's workdays and skips holidays; no sprint is needed. A copy you didn't finish is closed as won't do when the next one is added, so they don't pile up. With a time and the Day view set up, the copy goes into the block on at that time. **More** (or the gear's settings, under **Repeating tasks**) edits them alongside the every-sprint ones: the **Repeats** menu has every day, every week and every sprint. **Doesn't repeat** stops new copies and keeps the task.

**Every sprint:** for things you do once a sprint (refinement, a release, a focus group), add them under **Every sprint** in the gear's settings: a title, the sprint day it's due on (shown with its weekday, like "Day 4 (Mon wk 2)", or Last day), a value (Low by default), effort and list. Each sprint, a new task is added on its first working day (or as soon as Tasks opens after that), due on that day, at the bottom of your rank, so it's visible without taking over and rises as the due date gets close. Finishing one doesn't touch the next sprint's. A sprint whose due day has already passed is skipped. Deleting this sprint's task keeps it gone until the next sprint, and **Pause** stops new ones. With **Plan into** set to a block kind (like meetings), the task is also put in the first open block of that kind on its due day (that day's first open block if none matches). That happens once, when the task is made, so moving or unplanning it sticks. These tasks show an **Every sprint** chip. With **Use sprints** off, none are made (they wait in settings, marked paused while sprints are off).

**Offered by other apps:** inside Workshop, another app can offer every-sprint tasks to Tasks (Workshop's [handoffs contract](https://github.com/adavidson21/workshop/blob/main/docs/handoffs.md)). Tasks reads every app whose manifest lists `tasks` in `handoffs.sends` (`ws.apps.list()`; `SENDERS` in `js/offers-model.js`, Home and Dispatch, is the fallback), so a new sender needs no change here. Offers show at the top of **Every sprint** in the gear's settings as "Offered by" the sending app, with the day, block kind, value and effort, and a dot on the gear while any wait. **Accept** adds the every-sprint task (marked **From** that app); **Dismiss** hides the offer. Nothing is added until you click. When the sender changes an offer you already accepted, it shows again with **Update**, which changes that same task (title, day, block kind, value, effort, notes) and keeps its list, pause and the sprints it already made. An offer sent again unchanged does not show again. Tasks never writes the other app's data. On its own site Tasks shares no data with other apps, so it shows no offers.

**Captures from Home and Dispatch:** inside Workshop, a task captured in Home's quick capture or the Dispatch hub ([docs/hub.md](https://github.com/adavidson21/workshop/blob/main/docs/hub.md)) arrives as an offer with `payload.kind: 'task'` and `accepted: true`: you already accepted it where you typed it, so Tasks adds it the next time it loads, with no second click, and says so in a toast. It gets the title, people, waiting on, due date, urgent, value, effort, notes and list (by name; otherwise your first list). The title is never read as Quick add syntax. The task keeps `from: {app, id}`, so the same capture is never added twice.

`[` and `]` step to the previous and next working day; the date box jumps anywhere. Inside Workshop, `#/tasks/day/today` (or a date) opens the Day view.

## Delegating

Delegating is one step, and nothing is sent anywhere: Tasks only keeps track of it.

- **Assign picker:** `A` on a selected task, the person button on a row, or **Delegate** in its details. Type to find a person or group (your team first, then who you assign to most); `Enter` or `1` to `9` picks one. A new name offers to add a contact. **Waiting on them** is on by default: picking someone hands the task over, so it is waiting on them with a follow-up date. Turn it off to just involve them. The toast has **Undo** and **Just involve them**. Clicking someone already on the task takes them off. **Copy hand-off** puts the title, notes, ADO link and due date on the clipboard to paste into chat.
- **Quick add:** `>@name` hands off (waiting on them, with a follow-up date); `@name` only involves them. Groups work too: `>@leadership`.
- **Follow-up date:** 2 working days out by default (the Day view's workdays and holidays when a sprint is set, else Monday to Friday); change it in the picker (1, 2, 3, 5 or 10 working days), saved with the board. Every waiting task has one: turning on **Waiting on someone** (or `W`) fills it, Builds' Delegate and ADO's "waiting for author" PRs get one, and the first time this version opens, waiting tasks without a date get one (once per board).
- **Nudged** (on waiting rows on Today and People, and in details): you followed up, so the next follow-up moves out by the same number of working days and a breadcrumb says "Nudged @name".
- **Got it back:** the wait is over. The task keeps its people, goes back into your ranked list (not straight onto Today) and shows in To sort as **Came back** until you pick it for Today, finish it, delegate it again or dismiss it. A PR that comes back for review after "waiting for author" is marked the same way.
- Assigning in ADO stays in Builds; Tasks never writes ADO.

## Focus: start, breadcrumbs, wrap up

- **Start a task** with the play button on a Today row or in Today's header (the top task), **Start** in its details, or `S` on the selected task. One task is active at a time. While it runs, a focus band at the top of the page shows it on every view: the task, how long it has been running, its last breadcrumb, and breadcrumb, interrupted, **Pause** and done buttons. The timer turns amber after 90 minutes, and on its own site the browser tab's title shows the task too. Come back after 20 minutes or more away from the page and Tasks asks whether you are still on it, with a Pause button. Inside Workshop, the running task moves to Workshop's top bar instead, so it shows (with the same buttons) on every app; Pause there asks for the breadcrumb right under the bar. Tasks loads in the background when Workshop opens, so a task started earlier shows before you open Tasks. The active task never carries over to the next day.
- **Breadcrumbs** are the one "Where did you leave off?" system. Tasks asks in one line when you pause, when you switch to another task while one is unfinished, and, with focus hours on, when a focus block ends, lunch starts or you start focus now. `Enter` saves, `Esc` skips. One prompt per event, never two: a moment that asks about the same task as a prompt in the last two minutes, or while another sheet is open, does not ask again. The last breadcrumb shows under the task on Today and in the focus band (and Workshop's top bar) when you start it again, and its details list the newest three. **Add a breadcrumb** in its details, or the pencil in the focus band, leaves one any time.
- **First step** (optional, up to 120 characters): the line under the title in a task's details. While that task runs, the focus band and Workshop's top bar show the first step large and the title small. Wrap up asks for one on each of tomorrow's picks (skip any). Marking the task done clears it; starting it does not.
- **Stuck**, next to Pause in the focus band (inside Workshop: **Stuck on my task** in the command palette), has two choices. **Step away 5 min** pauses the task and asks for a breadcrumb; after 5 minutes one quiet line (no sound, no toast) offers **I'm back**, which starts it again, or **Not now**. **Make it smaller** asks for a first step, or **Split**: the rest becomes its own task right below this one, in the same list with the same people, due date, value and effort, and this one stays on Today. Nothing is counted beyond the pause and breadcrumb.
- **Focus hours and lunch** (Workshop's Settings, Focus hours; [docs/focus.md](https://github.com/adavidson21/workshop/blob/main/docs/focus.md)): during a focus block the To sort column folds to a rail with its count and when it comes back (captures and drops still land there; click it to open it anyway until the block ends), and new ADO items wait. PRs blocked on you stay pinned in Today's Reviews. During lunch Reviews folds to one line too. An ADO sync on its own and pickups from other apps show no toast then: the items land as always and are counted in Tasks' `held` summary card, which Workshop's release toast and Dispatch's digest read. PRs blocked on you still toast during focus. Day plan sections of kind `focus` and `lunch` replace Settings' hours for that day. With no templates, the Day view offers **Use the Maker/Manager template** (focus morning, lunch, meetings, reviews and admin, from your focus hours when set); Day plan settings has **Add Maker/Manager template**, which adds one to assign and replaces nothing. A block of another kind over lunch shows **Overlaps lunch**. When a focus block ends, lunch starts or focus starts now, Tasks asks for a breadcrumb on the running task (see Breadcrumbs). With focus hours off none of this shows.
- **Switch counter:** starting a task while another unfinished one is active counts as a switch. Finishing first and then starting is not one. **Interrupted** (or `I`) logs something that pulled you away without changing the task. Today's counts show in the bar once there is something to count. Nothing watches other apps or your computer: only what you start and log here counts.
- **In Builds:** inside Workshop, an ADO task that is also on Builds' board (shaped, defined or built there, or the Issue a feature was scoped from) shows a board icon on its row, **In Builds: <column>** as the tooltip, and its details show the same with **Open in Builds**. The New ADO work items review shows **In Builds: <column>** on items Builds already holds, so you can skip them knowingly. From Builds' summary (`tracked` card); Tasks never reads Builds' items. Turned off with the ADO row field.
- **Notes about a task:** inside Workshop, a task's details show one quiet line under its own notes: the notes in Notes that link to it (up to 3, then **+N**, which opens Notes searching for the link), each opening that note. **Copy link** (or `L` on a selected task) puts `[Title](ws:tasks/task/<id>)` on the clipboard, which Notes shows as a chip that opens the task. Notes' `[[` picker also offers your open tasks, from Tasks' `tasks` summary card. A link to a task that's gone says so instead of opening nothing.
- **Wrap up** (on Today, or **Wrap up the day** in Workshop's command palette) goes through what you finished, asks for a breadcrumb on each unfinished task you started today, and picks tomorrow's top 3, each with an optional first step. Picks get the next working day's Today (by the Day view's sprint workdays and holidays). Today's leftovers you don't pick go back to their lists, so tomorrow opens on only what you chose. Inside Workshop, it also offers each finished task to **People**: tick the ones worth keeping, adjust the line, pick Win, Learned or Note, and they wait in People for you to accept (Workshop's [handoffs contract](https://github.com/adavidson21/workshop/blob/main/docs/handoffs.md)). It can remind you 30 minutes before the Day view's day end, on that device. Inside Workshop with Notes on the site, **Add a wrap-up to today's note** (remembered on that device) writes four short lines into today's note in Notes: done, where you left off, tomorrow's picks, and the day's counts. It goes as an accepted note offer (`payload.daily`, `payload.section: 'Wrap-up'`, `payload.lines`); wrapping up again the same day replaces it, and Notes keeps your own edits to the section. The toast then offers **Open today's note**. Inside Workshop, `#/tasks/shutdown` opens it.

## Symbols

Rows and headers use small line icons instead of words; hover (or long-press) any of them for what it means, and `?` lists them all. Color shows up only when something needs you:

- On a row: a red circle for a PR blocked on you or a task that's been urgent too long, amber for due soon (red when overdue), blue for time to nudge or asked to review. Quiet gray for stale, waiting, every sprint, and ADO or PR links (with their number).
- People are initials; the list is a colored dot (each list keeps its color, in the sidebar too). The score shows on hover; the rank number says the order.
- Header buttons are round icons: start the next task, plan the day, wrap up, suggest order, weekly capacity, and the solid + to add a task.
- The bar under the header shows only while a task is running, with interrupted, pause and done, and today's switch and interruption counts.

### Row fields

The sliders button at the bottom of the sidebar picks which optional fields rows show: ADO item and PR numbers, AI review, agent status, due date, repeat, waiting, untouched a while, people, product, list color, where you left off, score, and the Start and Today buttons. A preview row shows the result as you go; changes apply on **Save**, and **Reset to defaults** shows everything again. It is one setting for every view, the Day view included, saved with the board so every window and Workshop follow it. It only hides: a view that already leaves a field out still does. Alerts that need you show either way (overdue, a blocking or asked PR, a nudge that is due, still urgent, and Pause on the task you are working on), and a task's details always show everything.

## Adding tasks

Press `N` or `/` anywhere. On its own, `Ctrl+K` (`Cmd+K` on a Mac) works too; inside Workshop, `Ctrl+K` is Workshop's command palette, where **Add a task** is one of the commands. Optional inline tags:

| Tag | Sets | Example |
| --- | --- | --- |
| `@name` | Person or group, by handle or name; a new name adds a contact | `@teammate`, `@leadership` |
| `>@name` | Delegate: the person or group, waiting on them, with a follow-up date | `>@teammate` |
| `!1` to `!4` | Value | `!4` |
| `!!` | Urgent | `!!` |
| `~xs` to `~xl` | Effort | `~m` |
| `^date` | Due: `today`, `tomorrow`, a weekday, `+3d`, or `YYYY-MM-DD` | `^fri` |
| `#name` | List or section (prefix match) | `#eng` |
| `+name` | Product, from Workshop Settings' Products: its name, another name, or the start of one. Archived products are not matched; an unknown `+word` stays in the title | `+lighthouse` |

Example: `Review design doc @Teammate !3 ~s ^fri #eng +lighthouse`

**Products:** a task can name the product it is for, with `+name` or the **Product** field in its details (shown when Settings has products, or the task already names one). Rows show the product's name (a row field you can hide). Tasks only reads your products (`settings.products`, Workshop docs/products.md) and keeps the product's id on the task as `product: 'p_<slug>'`, an extra field older readers keep as is.

**Cheat sheet:** the add box has a **Cheat sheet** button (or `Ctrl+/`, `Cmd+/` on a Mac, while typing) that opens every tag above with what it does, your own lists as `#tags` and products as `+tags`, the main routes (`1` Today, `2` Day, `3` Inbox, `5` People, `6` Done; click one to go there), the task keys you use most, and an example. Click a tag to put it in the box. It stays open or closed the way you left it, per window.

**Pasting from ADO:** paste a work item from ADO's **Copy to clipboard** (`Issue 12345: Title`) or its URL into the add box, a person's add box, or a task's title, and the task keeps the link: its row gets an ADO chip that opens the item, and its details say **Open Issue #12345 in ADO**. A bare URL starts the title as `ADO 12345: ` for you to finish. Pasted into notes, the URL is kept in the text. If ADO sync later finds the item assigned to you, it takes the task over (no duplicate); until then sync leaves it alone, so an item assigned to someone else is never closed as reassigned. Pasting an item already open on your board offers to open that task instead.

## Keyboard

`1` Today, `2` plan the day, `3` Today's To sort column, `4` This week on and off, `5` People, `6` Done. On Today, `Left`/`Right` move between the columns. `J`/`K` move through tasks, `Enter` opens details, `X` completes, `T` toggles Today, `A` hands off or adds people, `W` turns waiting on or off, `S` starts or pauses the selected task, `I` logs an interruption, `Alt+Up`/`Alt+Down` reorder, `Esc` closes. On an Inbox row: `1` to `4` sort it by value (effort M when empty), `T` Today, `0` won't do, `Enter` opens its card. On the card: `1` to `4` value, `Q W E R T` effort, `D` due, `U` urgent, `Space` Today, `Enter` save (also from the title, or `Ctrl+Enter` from notes), `S` or `Esc` close, `0` won't do. `Esc` leaves the column. Press `?` for the full list.

## Themes

Light and Dark, in the same editorial style as tools.alexisdavidson.org, follow your system setting by default and meet WCAG AA contrast. Inside the hub, flip between them with the round toggle in the top right corner; on its own, Tasks has a theme button at the bottom of its sidebar. The choice is saved per device and shared by every page of the hub. Themes from earlier versions (Slate, Nord, Dracula and the rest) carry over as the closer of Light or Dark.

Themes live in `shared/themes.css`, copied from Workshop (see Files from Workshop below). Change them in Workshop: see the [Workshop README](https://github.com/adavidson21/workshop#themes).

## Saving

- Everything saves automatically. The board is a set of files in the `docket` folder of your Workshop folder (`~/Workshop/docket/` unless you changed it in Settings; it was `tasks/` before Workshop renamed it): `lists.json`, `tasks.json`, `settings.json`. People live in Workshop's people directory (`settings/people.json`). Other apps can read them, and they stay if you remove Workshop. Nothing leaves your device: there are no accounts and no server.
- **Without Workshop running** (browser mode, like Tasks' own site before you pair it) Chrome can use the same kind of folder: in **Settings**, **Choose folder**, and pick your Workshop folder. Until you choose one, the board is saved in that browser; choosing a folder copies it in and keeps the browser copy. After Chrome restarts it may ask again: click **Allow** in the bar at the top of Workshop. Until then your changes stay on screen and are saved once you allow it.
- **Two windows stay in sync.** A change in one shows up in the other within a moment, and changes made in both at once are merged task by task: where both changed the same task, the later change wins. Nothing is overwritten wholesale.
- **If a save fails** (for example the disk is full, Workshop stopped, or Chrome is waiting for you to allow the folder), the folder icon turns red and says "Not saved yet". Your changes stay on screen and are saved as soon as it works again. The file on disk is never left half written: the previous version stays until the new one is complete.
- **The folder icon** is the file menu: it says where the board is saved, and has **Download an Excel copy**, **Download a backup (.json)** and **Import a file** (an Excel file, or a backup). The Excel file has one sheet per list; files from earlier versions still import. A backup is a Workshop bundle (`workshop-<date>.json`) with everything, including ADO settings and deletions, and merges into a board instead of replacing it. The **Settings** app can also export and import every app's data.
- Folder sync (keeping `tasks.xlsx` in a folder) is gone: the board is already a file on disk when Workshop runs.

### Moving your board into Workshop

- **Same site, nothing to do.** The first time this version opens, a board saved by an earlier version in the same browser and site moves in by itself, once. The old copy is left in place as a backup.
- **From a board saved in a browser to Workshop on your computer.** Pairing Tasks' own site with Workshop does not bring a board saved in that browser along, and a browser can't read another site's storage, so move it with a file: before pairing, open the folder icon and choose **Download a backup (.json)** (or **Download an Excel copy**). Then in Workshop, folder icon, **Import a file**. Into an empty board it comes in as it was; into a board with tasks, Excel asks whether to add or replace, and a backup merges.

## Work items from Azure DevOps and GitHub

Your ADO Issues, Bugs and User Stories assigned to you, your GitHub issues assigned to you, and pull requests waiting on your review in either, show up as tasks in a **Work items** list (called **ADO** on boards from before Tasks 11, which keep that name), and in All lists next to everything else. Read-only for now.

**Both at once:** turn on Workshop's ADO connector, its GitHub connector, or both. Tasks syncs each one that is on and ready, in turn, and a task remembers which one it came from: its row and details say **Open Story acme/web#12 in GitHub** or **Open Issue #12345 in ADO**. When one tracker can't be reached and the other can, the working one still syncs and the sync button turns amber with the other's message. A GitHub sync never closes an ADO task, and the other way around. GitHub issues are typed from labels (`bug`, `story`, `feature`, `epic`, `task`; no label is an Issue), `P1` to `P4` labels set the starting value, and the milestone's due date fills Due. GitHub's settings and token are in Workshop **Settings**, GitHub (see Workshop's `connectors/github/README.md`).

**Coming from Tasks 10:** a board's ADO data moves over by itself the first time Tasks 11 opens it (`state.ado` became `state.tracker`, a task's `ado` link became `item` with `system: "ado"`).


**How it connects:** only through Workshop's ADO connector, on the same computer. That works inside Workshop. The connector keeps its connections (server, collection, project, which repos to watch for PRs) in Workshop's settings, and your PAT stays in an environment variable on your computer: it never touches the page.

**Setup:**

1. Install Workshop on this computer, or start it if it is installed (`workshop open`). See [Workshop](https://github.com/adavidson21/workshop).
2. Make a PAT with **Work Items (Read)** (add **Code (Read)** for pull requests and **Project and Team (Read)** for team PRs), then click **Add token** beside the connection's PAT in Settings and paste it (or run `workshop pat ADO_PAT`).
3. In Workshop **Settings**, turn on the **Azure DevOps** connector and add your connection, or **Import settings from a file** with the `ado-helper.json` you used before. Set **PAT expires**.
4. On Tasks' own site, pair it once: folder icon, **Use Workshop on this computer**, then allow the site in the window that opens. Inside Workshop there is nothing to pair.

Tasks starts syncing by itself the first time it sees the connector ready (no Connect click here); **Disconnect** in ADO Settings turns that off for this device until you click Connect again.

**When ADO can't be reached,** the ADO button (sync arrows, bottom of the sidebar) turns red, its tip and its Settings say what to do, and nothing syncs until it is fixed:

- Workshop is not installed or not running, or this site is not paired: install or start Workshop on this computer and pair this site.
- The site was paired but Workshop does not answer: start Workshop (`workshop open`) and reload the page.
- Workshop stopped while Tasks was open: start it again; Tasks picks it up by itself.
- The ADO connector is off or not set up: turn it on in Workshop **Settings**.

The ADO button also shows the connector's own messages: a missing or rejected PAT turns it red and skips the sync (the tip says what to do, usually replace the token in Settings, Tokens & sign-ins), and a PAT that expires within two weeks turns it amber while sync keeps working.

**Tasks' own sync settings** are in its sync Settings (the sync button), saved with your board: how often to sync, whether new work items wait for you, and the starting value and urgent flag for each PR tier. They are not connector settings.

**Coming from `ado_helper.py`:** the Python helper was retired in Docket 5.4.0. A board it synced keeps working through the connector: work items are matched by their ADO id and PRs by collection, project and PR id, so nothing is added twice, and your notes, values and ranks stay. Stop the helper (and remove it from startup, `py ado_helper.py --no-startup`) once the connector syncs. If ADO Settings still shows the helper's Connect steps, reload the page to get this version.

**What syncing does** (every 10 minutes by default while the app is open, when you switch back to it, or with Sync now):

- **New work items wait for you to pick them.** The sync button shows a count, and a toast offers Review. In the review list, check what you want and choose **Add**, or **Skip unchecked** to also dismiss the rest for good. **Later** keeps them waiting. Items closed or reassigned before you pick them drop off on their own. To skip this step, choose **Add them automatically** in ADO Settings. PRs are always added automatically.
- Added items become tasks in the ADO list. ADO Priority 1 to 4 sets a starting value (High to Trivial); effort is left for you in To sort. ADO's due or target date fills Due.
- Title, state and due date follow ADO. Your notes, value, effort, rank, Today and people stay yours.
- Resolved, Closed or Done in ADO: completed here. If it gets reactivated, it reopens. Removed in ADO: marked won't do.
- Reassigned to someone else: marked won't do with a note saying who and when, so it's under Done. If it comes back to you, it reopens.
- Deleting an ADO task here keeps it from coming back.

Work item types and which states count as closed are connector settings in Workshop **Settings** (`types`, `closedStates`, `removedStates`). A PAT with Work Items (Read) is enough for work items.

### Pull requests to review

Active PRs where you or one of your teams is a reviewer are sorted into three groups:

| Group | When | Starting value | Urgent |
| --- | --- | --- | --- |
| Blocking | You're a named, required reviewer | High | Yes |
| Pending | You're a named, optional reviewer | Medium | No |
| Pending, team | Only your team was added, so any teammate can take it | Low | No |
| Not needed | Not required, and team only, or every required reviewer already approved, or 2 or more others approved | | |

Blocking and Pending PRs become tasks in **ADO > Pull requests**, titled `Review: <PR title>` (rows show just the PR title next to the PR chip). The starting value and urgent flag are defaults; change them per group in ADO Settings.

**Not needed** PRs never become tasks and are left out of Dispatch too. Workshop's ADO connector decides, so set the rules in Workshop **Settings**, Pull requests, **PRs that don't need you** (team-only PRs are on that list by default, so Pending, team only shows up when you turn that rule off). A PR task that stops needing you is marked won't do ("Doesn't need you"). A PR you are required on, or already voted Waiting for author on, always stays yours.

**Planned into your day:** with a Day plan, each new Blocking PR goes into the next block of kind `reviews` and each new Pending PR into the next block of kind `admin` that has not ended yet, today or a coming work day (on Today when the block is today). Change the kinds in ADO Settings, **Plan PR reviews into Day plan blocks of kind** (empty: not planned). No block of that kind: the task stays unplanned. A PR that moves to Blocking moves to its block; one you planned yourself is never moved. A PR waiting for its author is not planned.

A Blocking PR where every other required reviewer has already approved shows **Last approval**. Effort starts at S. Age counts from when the PR was opened, so old PRs rise in the list. PRs never go stale or back to the Inbox: what they need is a review.

- **Your vote decides when it's done.** Approve, Approve with suggestions or Reject completes the task. Waiting for author moves it to Waiting with the author attached, so it shows on their People card. If your vote resets after a new push, it comes back to you.
- **Team PRs** complete when a teammate votes for the team.
- **Completed or abandoned** in ADO completes the task. Removed as a reviewer, back to draft, or not found marks it won't do.
- If a PR moves between tiers (for example, someone adds you as required), value and urgent follow unless you've changed them.
- Drafts and your own PRs are skipped. Deleting a PR task keeps it from coming back.

### Tandem reviews PRs first

With Workshop's opencode connector on and its **Review new PRs as soon as they are found** setting on (Workshop Settings, opencode, PR reviews; on by default), every sync hands the PRs waiting on you to Tandem, which runs a first-pass `/pr-review` on the new ones and on PRs with a new commit. Drafts only: nothing is posted, voted or changed in ADO.

- **Blocking** PRs become tasks right away with an **AI reviewing** chip (the row is dimmed a little).
- **Pending** PRs wait until their review ends, then show up already reviewed. They also show up when Tandem stops to ask something, when the review fails, or after the hold limit (60 minutes by default, set in ADO Settings).
- The chip then shows the recommendation (**AI: Approve**, **AI: Changes**, **AI: Questions**), in the warning look for high risk or blocking comments. Hover for the risk and draft comment counts; click it, or **Open in Dispatch** in the drawer, to read the drafts. A failed or late review has **Review again**.
- A new push starts the review over on the same task.
- Connector off or not ready, opencode not connected, or the setting off: PRs land as they always did, and held ones land at once.

**Filtering PRs:** the menu under each view's title (the scope, like "All lists") has a **Pull requests** filter: **All**, **Only ones that need me** (hides Team PRs, the ones any teammate can take) or **None**. It applies to every view and to the sidebar counts, and the title line says how many it hides (for example "4 team PRs hidden"). It is per window, like the scope, so a second window can still show everything. Picking the Pull requests list itself always shows its PRs, even with None. Home and other apps still see every PR.

**Setup:** in Workshop **Settings**, add a PR source for each collection and project to watch (on the **Repos** tab), optionally limited to some repos. This can be a different collection than your work items, and you can add more than one. Your PAT also needs **Code (Read)**, plus **Project and Team (Read)** for team PRs. The connector's `prTeams` setting limits which of your teams count (empty means all of them).

## Reports

Team reports moved to **Roadmaps** in Tasks 4.18.0 (Roadmaps' roadmap list, **Team reports**). They read your team's ADO history through Workshop's ADO connector. Inside Workshop, the ADO menu's **Team reports in Roadmaps** and an old `reports` link open them there. Roadmaps takes your team profile from Tasks the first time it opens in the same browser.

## eng-agents stages

When Workshop runs on this computer with the opencode connector on (see [Agents](https://github.com/adavidson21/workshop#agents) in the Workshop README), ADO tasks here show their [eng-agents](https://github.com/adavidson21/eng-agents) stage next to the ADO chip (Spec, Plan, Build 2/5, Review, and so on). Amber means it needs you, including when autopilot stops for you; a pulsing dot means an agent or autopilot is working. Hover for the next step in plain words, or click to open that item in Agents.

An ADO task not started yet gets **Start as feature** or **Start as bug** in its details. That runs `/start` in opencode for you.

**Says where sent work goes (13.1.0).** Every label that pointed at "Builds" or "the floor" now names the place you see, **Agents** (`placeName` in `shared/sent.js`): **Open in Agents**, **Answer in Agents**, **In Agents: Shape**. Start as feature or bug toasts "Sent to Agents" with **Open Agents**, and Send to agents says it opens Agents and starts there.

**Agents on the task (13.0.0).** Tasks is home: the agents' floor is its **Agents** tab (Builds, beside **Tasks** in the top bar), and a task shows the agent work it started without switching apps. In a task's details, **Agents** lists each run with where it is on the floor (Plan, Build, waiting on you), **Read** opens its plan or findings right there, and **Open on the floor** or **Answer on the floor** goes to it. The row shows the run that needs you first. Agent work is optional and can be only part of a task: leave the box blank and **Send to agents** sends the whole task, or type a step or a question to send only that. Send as many parts as you like; the task stays yours, and it is done when you mark it done, never because a run finished (`js/agent-runs.js`, `js/tandem-build.js`).

**All tasks (12.5.0).** A place in the sidebar (or `7`) with every open task in the lists you picked, grouped by list: To sort, ranked, waiting and PR reviews alike, so a task that is not on a day is never out of sight. Filter to **Not on a day**, **To sort** or **Waiting**. New work items from ADO waiting to be added show at the top, and when the Personal tasks switch or a product or PR filter hides tasks, it says how many and how to see them. The Lists menu now counts only what picking a list shows (`js/all-view.js`, `js/all-model.js`).

**Build with Tandem (12.4.0).** Any other open task can go to Builds' agents too: **Build with Tandem** in its details, or `B` on a selected task. Builds' drop box gets the title, first step, notes and a link back to the task, guesses whether it is a build, a log to diagnose or a question, and starts it once Tandem is ready. The click or key is the approval. Inside Workshop only, while Builds is on (`js/tandem-build.js`).

Stages update when the connector reports a change, and when you switch back to the page. Without the connector (browser mode, or the connector off) nothing changes.

## Install it as a desktop app

Install Workshop: see the [Workshop README](https://github.com/adavidson21/workshop#install-it-as-a-desktop-app). Pop Tasks out to give it its own window.

## Code

No build step. `index.html` is the page; `app.json` describes the app to Workshop ([docs/app-manifest.md](https://github.com/adavidson21/workshop/blob/main/docs/app-manifest.md)) and lists the files to keep for offline use; `app.css` is Tasks' own styles (shared buttons, menus and themes come from Workshop's `shared/`). Workshop's service worker keeps it working offline. The code is in `js/`, one ES module per concern:

| File | What's in it |
| --- | --- |
| `constants.js`, `util.js` | Scales, quadrant names, icons; DOM and date helpers |
| `model.js` | Implied due, urgency, score, tiers, quadrants (pure functions) |
| `state.js` | Board shape, migration, sanitize, per-window UI state (view, lens, scope) |
| `storage.js`, `store.js`, `store-format.js` | Saving through the SDK and keeping windows in step; the file menu; the board as four collections (pure, tested in `test/`) |
| `quick-add.js`, `actions.js` | Quick add syntax; task actions |
| `products-link.js` | Your products from Workshop Settings: `+product` matching and the Product field (pure parts tested in `test/products-link.test.mjs`) |
| `render.js`, `views.js` | Frame, sidebar, header, rows; each view |
| `row-fields-model.js`, `display.js` | Which optional row fields show (pure, tested in Node); the Row fields sheet behind the sidebar sliders button |
| `drawer.js`, `overlays.js`, `command-bar.js` | Task details; modal, menus, toast; the command bar |
| `excel.js` | Excel export and import |
| `drag-drop.js`, `people.js`, `events.js` | Drag and drop; people; global handlers and tooltips |
| `ado.js`, `eng.js` | ADO sync; eng-agents stages |
| `pr-ai.js`, `pr-ai-model.js` | Tandem's first-pass PR reviews: held PRs, chips, drawer (the model is pure functions) |
| `dayplan-model.js`, `dayplan-format.js` | The Day view's model: sprint math, templates, every change to a day, undo; and how it is stored (pure, tested in `test/dayplan.test.mjs`) |
| `onboarding.js` | The first-run tour |
| `focus-model.js`, `focus-format.js` | Focus: the active task, the day's activity log, breadcrumbs and switch counts; and how the log is stored (pure, tested in `test/focus.test.mjs`) |
| `focus.js` | The focus log's state and saving, the focus band, breadcrumb prompts, Stuck and the Wrap up ritual |
| `focus-hours.js`, `focus-hours-model.js` | Focus hours and lunch (Workshop's `shared/focus.js`): the watch, the held card and labels, what is held (pure parts tested in `test/focus-hours.test.mjs`) |
| `first-step-model.js` | A task's first step and Split (pure, tested in `test/first-step.test.mjs`) |
| `maker-manager.js` | The Maker/Manager template and the "Overlaps lunch" check (pure, tested in `test/focus-hours.test.mjs`) |
| `dayplan.js`, `day-view.js` | The day plan's state and saving (the same write loop as the board); the Day view, its settings and the drawer's Plan for field |
| `offers-model.js`, `offers.js` | Every-sprint offers and accepted task captures from other apps: which to show or add, accepting and dismissing (pure, tested in `test/offers.test.mjs`); reading the senders' collections inside Workshop |
| `ws.js` | The connection to Workshop through the SDK (`shared/workshop-sdk.js`): shell, data, connectors |
| `main.js` | Startup: the one module `index.html` loads; it imports the rest |

Each module imports what it uses. Modules import each other in a cycle, so code that runs at load must not use another module's state: put that in an init function `main.js` calls (like `adoInit`). Imported bindings are read-only; change another module's variable through its setter (like `setSel`). When you add a file, add it to `files` in `app.json` (`test/app-files.test.mjs` catches a miss). Talk to the shell, data and connectors only through `ws.js`.

`window.__tasks` is the only global: it exposes the model and sync functions for automated checks (`test/e2e.py` here, and Workshop's `tests/e2e.py`). From Workshop's root, `node --test "apps/tasks/test/*.test.mjs"` tests the storage format, the day plan, the save engine and the file list in Node; `python apps/tasks/test/e2e.py` runs Tasks' page in headless Chrome. `test/fixtures/` holds a synthetic board exported by version 4.0.0 (Excel and its localStorage copy) for the round-trip and move checks.

### Files from Workshop

Tasks uses Workshop's public shared files (`../../shared/`, listed in Workshop's `docs/shared.md`) and nothing from other apps; `tests/check-boundaries.mjs` checks it. A merge to Workshop's `main` deploys it; bump `version` in `app.json` when shipping a change. Tasks' data id stays `tasks`.

### Storage format

The board is three collections in the Workshop data format ([docs/data-format.md](https://github.com/adavidson21/workshop/blob/main/docs/data-format.md)): `tasks.lists` v1, `tasks.tasks` v4 (capacity in `meta`; a task's `who` is people and group ids from Workshop's people directory, [docs/people.md](https://github.com/adavidson21/workshop/blob/main/docs/people.md), read and added to with `ws.people`; a task's optional `cameBack` is the date work you waited on came back, cleared once handled), and `tasks.settings` v1 (no items; Tasks' own ADO behavior in `meta.ado`, `meta.onboarded`, the date the first-run tour was shown, `meta.rowFields`, `{hidden: [keys]}`, the optional row fields that are hidden, absent when none are, and `meta.follow`, `{days, filled}`, the follow-up in working days for delegated tasks and the date waiting tasks without a date were given one, absent while days is 2 and nothing was filled; keys this version doesn't know are kept). Tasks v3 kept names in `people`; a v3 board or backup is read, and its names become contacts and ids once the directory has loaded. An old `tasks.people` file is left alone and not read. Which view, lens, scope and PR filter (`prs`) a window shows is per window, kept with the sidebar state in `localStorage` (`tasks.ui`), not in the data. Other apps reading these files should check `schema` and `version` and treat an unknown version as unreadable.

The Day view adds these collections, all version 1, in the same format (change stamps, tombstones, unknown fields kept, read only when the version is not newer):

| Collection | Holds | Schema |
| --- | --- | --- |
| `dayplan/settings` | No items. The sprint in `meta.sprint`: `enabled` (false when sprints are off; missing means on), `anchor` (a sprint's start date), `lengthWeeks`, `workdays` (0 is Sunday), `holidays`, `dayStart`, `dayEnd`. `meta.handled`: offers from other apps already accepted or dismissed, as `<app>:<offer id>:<fingerprint of its text and payload>`, newest 200 (written once there is one) | `schemas/dayplan-settings.schema.json` |
| `dayplan/templates` | Items are templates: `{id, name, days, last, weekdays, sections}` (`days` and `last` are used with sprints, `weekdays`, 0 is Sunday, without) | `schemas/dayplan-template.schema.json` |
| `dayplan/recurring` | Items are every-sprint tasks: `{id, title, dueDay, last, planKind, value, effort, listId, notes, paused, made}` (`made`: start dates of sprints that already got their task), plus `from: {app, id}` on a task accepted from another app's offer (an optional field older readers keep as is) | `schemas/dayplan-recurring.schema.json` |
| `dayplan/days/<yyyy>` | Items are days keyed by date: `{id: date, template, sections, slots: [{taskId, sectionId, order}], shift, carry}` | `schemas/dayplan-day.schema.json` |

The focus log adds one more kind of collection, version 1, in the same format:

| Collection | Holds | Schema |
| --- | --- | --- |
| `handoffs` | Items are offers to other apps (`tasks.handoffs` v1, Workshop's [docs/handoffs.md](https://github.com/adavidson21/workshop/blob/main/docs/handoffs.md)). Wrap up offers finished tasks to People with id `h_<task id>_<date>`; offers older than 60 days are removed | Workshop's `handoff-item` schema |
| `summary` | Tasks' summary for other apps (`tasks.summary` v1, Workshop's [docs/summaries.md](https://github.com/adavidson21/workshop/blob/main/docs/summaries.md)): cards `board` (per day: Today, triage, overdue, due this week, follow-ups due as `nudges`, and `cameBack`; Up next; the team), `day` (with `focus` and `lunch` from sections of those kinds, and the day's `start` and `end` from Day settings on working days, for focus hours' Day's done, Tasks 10.2.0), `lists` (capture targets), `people`, `done-week` (tasks finished in the last 7 days, for Home's weekly status draft), `blocking` (PRs blocked on you), `needs` (one row per kind for Home's Needs you: PRs blocked on you, follow-ups due, came back, new ADO items, overdue; Tasks 7.0.0) and `held` (what focus hours held), rewritten after every save (`js/summary.js`). Home, People and the Dispatch hub read it instead of the collections above | Workshop's `summary-card` schema |
| `focus/days/<yyyy>` | Items are days keyed by date: `{id: date, events: [...]}`. An event is `{at, type: 'start', taskId, switch}`, `{at, type: 'stop', taskId, why}` (`why`: pause, done or shutdown), `{at, type: 'interrupt'}` or `{at, type: 'shutdown'}`; `at` is an ISO time | `schemas/focus-day.schema.json` |

Tasks also reads, never writes, the `handoffs` collection of each app listed in `SENDERS` (`js/offers-model.js`; `home` and `agents`), as `<app id>.handoffs` at version 1 only: items addressed `to: 'tasks'` with `payload.kind: 'every-sprint'` (`title`, `dueDay` or `last: true`, `planKind`, `value`, `effort`, `notes`), or `payload.kind: 'task'` with `accepted: true` (`title`, `list`, `who` (directory ids), `waiting`, `due`, `urgent`, `value`, `effort`, `notes`). Handled task captures are kept in `meta.handled` as `<app>:<offer id>:task`, and the task itself keeps `from: {app, id}`. Any other version reads as nothing offered.

The active task is worked out from today's events, so two windows agree on it and it never carries over. Merging is per day, later change wins. A window loads this year and last year. Breadcrumbs are saved on the task as `crumbs: [{at, text}]` (newest ten, oldest first), an extra field older readers keep as is, so `tasks.tasks` stays at v3. A first step is saved on the task as `firstStep` (up to 120 characters), an extra field too, removed when the task is done. Focus hours' old left-off note (`leftOff: {text, at}`, 6.4.0 to 10.0.0) is copied into the breadcrumbs on load (at its own time, unless a breadcrumb with the same text is already there); `leftOff` itself is kept as is and never read or written again. Backups include the focus log, and importing one merges it.

A section (block) is `{id, name, kind, color, around, minutes, capacity}`, plus `lost: true` on a day (`schemas/dayplan-section.schema.json`). Slots live on the day, not on tasks, so `tasks.tasks` stays at v3. A task made by an every-sprint item has id `r_<item id>_<sprint start>` (so two windows make the same one) and `recur: {id, sprint}`, an extra field older readers keep as is. A date with no record shows its template; a record is written on its first change, with the template's blocks copied in. Merging is per item: per template, or per day, later change wins, like tasks. A window loads last year, this year and next year, and any other year when you open a date in it. Backups include the day plan, and importing one merges it.

### Upgrading from the previous version

Boards migrate automatically on first load: High/Low value becomes High (4) or Low (2), Important becomes Medium or Low when no value was set, High/Low effort becomes L or S, and Urgent becomes the urgent flag. Existing tasks keep their created dates, so expect a one-time batch of stale tasks (Plan week's Stale filter). Reload each device once after deploying, before editing.

## License

[MIT](LICENSE). Bundled fonts and libraries keep their own licenses: Workshop's `shared/fonts/OFL-*.txt` and `shared/vendor/LICENSE-SheetJS.txt`.
