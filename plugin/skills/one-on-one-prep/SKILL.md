---
name: one-on-one-prep
description: Prep a 1:1 from the manager's own Workshop record (receipts, last 1:1 notes, follow-ups, shared tasks, goals). Use when asked to prep, plan or get ready for a 1:1 or one-on-one with someone.
---

# 1:1 prep

Draft talking points for the manager's next 1:1 with one person, from Workshop. You draft; the manager decides what to say.

## Gather

1. Find the person: call Workshop's `person` tool with the name given (in opencode the tool is `workshop__person`). If no one matches, call `people_list` and ask which person they meant.
2. If `person` says People is off for Claude, stop and reply: "People is off for Claude in Workshop. To prep 1:1s, run `workshop mcp access people on` and ask again." Do not guess from other sources.
3. Read the last 1:1 note with `one_on_one_notes` (count 1). Read one more (count 2) only when the last note is short or refers back.
4. `person` already returns receipts since the last 1:1, open follow-ups from the last note, open tasks with them and this quarter's goals. Use only those and the notes.

## Write

Reply with these sections, in this order, one line per point:

- **Wins to recognize** (at most 5): from win and feedback receipts and tasks they finished. What happened and why it is worth saying out loud.
- **Follow-ups from last time**: each open follow-up from the last note, as written, plus tasks waiting on them. Say where each came from (last 1:1, Tasks).
- **Blockers to ask about** (at most 5): overdue or waiting tasks, phrased as questions about what is in the way. Never as blame.
- **Growth** (at most 3): from growth receipts and goals at risk, as topics to explore together.
- **Goals check**: key results marked at risk or off track this quarter, if any.
- **3 questions**: exactly three open questions that follow from the above. Not yes or no.

Under a section with nothing, write "Nothing in Workshop."

## Rules

- Never rate, rank or compare the person with anyone. Never give an opinion of them.
- Never add a fact, date, number or name that Workshop did not return.
- Write casually and briefly, the way a manager talks. No em dashes.
- Do not write anything to Workshop unless asked. If the manager asks to save the agenda, use `note_append` with a path they agree on.
