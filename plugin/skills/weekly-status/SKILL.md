---
name: weekly-status
description: Draft the manager's weekly status update from Workshop (tasks done this week, what is in progress, roadmap items, risks). Use when asked for a weekly status, weekly update, status report or what got done this week.
---

# Weekly status

Draft a short weekly status from Workshop for the manager to edit and send.

## Gather

1. Call Workshop's `brief` tool (in opencode, `workshop__brief`) for today's date, what is overdue and what is due.
2. Call `tasks_list` with view `done` and `since` set to this week's Monday (or the date the manager gives) for what got finished.
3. Call `tasks_list` with view `waiting` for what is waiting on others.
4. Call `roadmaps_list`; for each roadmap with items, call `roadmap` and keep only items whose dates touch this week or next, or whose status is at risk or blocked.
5. If the manager names a product or team, call `knowledge` with it so names and terms are right.

## Write

```
Week of <Monday's date>

Shipped
- <one line each, outcome first>

In progress
- <one line each, with what is next>

Risks and asks
- <what is late or blocked, and what would unblock it>, or "None"

Next week
- <the top 3 things>
```

## Rules

- At most 6 lines per section. Merge small tasks into one line.
- Plain words a stakeholder outside engineering could follow. No task ids, file names or tool names.
- Only facts Workshop returned. If a section has nothing, write "Nothing this week."
- Do not write to Workshop unless asked. If asked to keep it, use `note_append` with path `today`.
- No em dashes.
