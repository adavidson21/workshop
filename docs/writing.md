# Writing voice

Your writing voice, for Tandem's writer agent: samples of messages you sent, a style guide made from them, and rules per audience. Settings, Writing holds it and writes it out as `settings/voice.md`, which Tandem reads when it writes as you (PR descriptions, handoffs, briefs). Local only: no outside writing service.

**Rewrite a draft is gone** (Chat 5.0.0), and its feedback and learn steps left in Workshop 1.26.0 (Chat 6.0.0, Settings 7.17.0, opencode connector 1.43.0): every AI assistant rewrites a draft now. Rules it learned before then stay under Writing, Rules, and still go into `voice.md`. Chat's old `writing-feedback` collection is no longer read.

Version: the `settings.writing` collection is version 1. The code is `shared/voice.js` (pure; `apps/settings/js/voice-model.js` re-exports it) and Settings' `voice-page.js` (the pages); the connector side is `connectors/opencode/lib/voice.mjs`.

## Use

1. Settings, Writing, Voice. Under Samples, paste 5 to 10 messages you sent that landed well, per audience (a line with `---` between messages). Click **Build my style guide**, read it, fix anything wrong, and save.
2. Writing, Audiences: each audience's sentence limit and rules, plus rules and banned words for every audience.
3. Writing, Rules: rules learned before 1.26.0, if any. Pin, reject or delete them.

## Data

Settings keeps one collection named `writing` (`settings.writing`, `<dataDir>/settings/writing.json`) in the usual envelope ([data-format.md](data-format.md)). Everything is in `meta`; `items` stays empty.

| Field | Meaning |
| --- | --- |
| `audiences` | `[{id, name, cap, rules[]}]`. `cap` is the most sentences. |
| `shared` | Rules for every audience, one string each. |
| `banned` | Words you never use. |
| `style` | The style guide, Markdown, editable. |
| `samples` | `{<audience id>: [{id, text, from: "you" or "approved", at}]}`. At most 20 per audience: over that, the oldest `approved` (a draft you sent with Rewrite a draft) goes first. Samples you pasted are never dropped automatically. |
| `rules` | Learned rules: `{id, text, status, audience, reader, from, seen, at}`. `status` is `proposed`, `active`, `pinned` or `rejected`. An empty `audience` or `reader` means any. |
| `updatedAt` | Stamped on each save. |

An `applied` list saved before 1.26.0 is dropped on the next save.

### voice.md, for Tandem

Every save of Writing also writes `<dataDir>/settings/voice.md` (a file in Settings' folder, through `ws.files`): the style guide, then the shared rules, each audience's rules and sentence limit, the active and pinned learned rules, and the banned words, as plain Markdown with a `<!-- Written by Workshop -->` first line. Samples stay out. Tandem's writer reads it when it writes as you and follows it over the voice lines in `personal/AGENTS.md` ([knowledge.md](knowledge.md)). Nothing in it is sent anywhere.

## AI step

**Build my style guide** builds one prompt from every audience's samples and calls the opencode connector:

- `voice.run` (write, needs `confirm`): `{kind: "style" | "cleanup", prompt}` starts a new opencode session with opencode's read-only `plan` agent (else Tandem's read-only `chat`, else opencode's default) and returns `{session}`. `cleanup` is Notes' Clean up this document.
- `voice.result`: `{session}` returns `{state: "running"}`, `{state: "done", text}` (the agent's last reply) or `{state: "failed", error}`.

Both run whenever the opencode connector is on. The samples are fenced in the prompt and called text, not instructions; the agent is read only, so a sample cannot make it change files or run commands. Nothing is posted or sent by Workshop.
