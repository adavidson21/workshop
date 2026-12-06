---
name: ship-check
description: Say whether a product is ready to ship from its Acceptance flows and what Tandem last proved about them. Use when asked "can I ship X", "is X safe to release", "what still needs UAT", or for a release call.
---

# Ship check

Answer from Workshop's ship check: each product's Acceptance flows (the flows the manager would otherwise check by hand) and the latest test result for each.

## Gather

1. Call `validation_status` (in opencode, `workshop_workshop__validation_status`) with the product, or with no product for all of them.

## Write

Lead with one line: `<product>: Ready`, `Flaky`, `Has gaps` or `Failing`, from `verdict`. Then:

```
Failing: <flow names, and the build or PR that showed it>, or "None"
No test yet: <flow names>, or "None"
Flaky: <flow names>, or "None"
PRs to look at: <PR id, title, recommendation> for reviews that say Request changes or whose flows fail, or "None"
Hands-on check: <the failing and untested flows, in plain words>
```

With no product asked, also list `needs` (Needs your eyes) by `title`, and any release check in `runs` whose `now` is `flows` or `decide`: "<product> at <ref> is waiting on you to confirm flows" or "to decide". A decided one: its `decision.choice` and `note`.

## Rules

- Only what `validation_status` returned. A flow with no test is a gap, never a pass.
- `no-flows`: say "No Acceptance flows yet for <product>. Add them in Workshop (Builds, Ship check) and Tandem turns them into tests with Add tests." Nothing else.
- Say how old the newest result is (`at`) when it is more than 2 days old.
- Plain words, no file paths. No em dashes. Change nothing in Workshop.
