---
name: standup
description: Draft the manager's standup update (Yesterday, Today, Blockers) from Workshop tasks. Use when asked for a standup, daily update, or what I did yesterday and am doing today.
---

# Standup

Draft a standup from Workshop's Tasks. Look back 1 working day, or 3 on a Monday, or what the manager asks for.

## Gather

1. Call `brief` (in opencode, `workshop__brief`): today's picks, overdue tasks and follow-ups due.
2. Call `tasks_list` with view `done` and `since` set to the look-back day.
3. Call `tasks_list` with view `waiting` for what is blocked on others.

## Write

Reply with exactly this and nothing else:

```
Yesterday:
- <task finished, in plain words>
Today:
- <today's picks, then overdue tasks>
Blockers:
- <what is waiting on whom and overdue>, or "None"
```

## Rules

- At most 5 lines under each heading. Today's picks come before anything else under Today.
- A blocker is a waiting task whose follow-up date has passed, or an overdue task the manager cannot do alone.
- Plain words, no task ids. Only tasks Workshop returned. No em dashes.
- Do not change anything in Workshop.
