# Connector module

Version: **`api: 1`**. A connector is the only code in Workshop that talks to an outside system (ADO, GitHub, opencode, Cloudflare, Google Play, MCP servers). Apps never call outside systems; they call a connector through the agent.

## Where it lives

`connectors/<id>/index.mjs`, a plain ES module with no build step. The folder name is the connector's `id`. The agent loads only connectors enabled in `config.json` (`connectors.<id>.enabled`), but lists every connector it finds so the Settings app can offer to enable it.

The test fixture [tests/fixtures/connectors/echo/index.mjs](../tests/fixtures/connectors/echo/index.mjs) is a complete, minimal example. `tests/check-contracts.mjs` checks every `connectors/*/index.mjs` in the repo against this document.

## Exports

The module's default export is one object:

```js
export default {
  api: 1,
  id: 'ado',
  name: 'Azure DevOps',
  version: '1.0.0',
  configSchema: { /* see below */ },
  test: { action: 'workitem.get', arg: 'id', label: 'Work item ID' },
  actions: {
    'workitem.get': {
      title: 'Get a work item',
      write: false,
      argsSchema: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      async run(args, ctx) { /* returns JSON-serializable data */ }
    }
  },
  async start(ctx) {},
  async stop() {},
  status() { return { state: 'ready', message: null }; }
};
```

| Export | Required | Meaning |
| --- | --- | --- |
| `api` | yes | `1`. The agent refuses a connector with another value and logs why. |
| `id` | yes | Matches `^[a-z][a-z0-9-]{0,39}$` and the folder name. |
| `name` | yes | Shown in Settings. |
| `version` | yes | The connector's own version, `major.minor.patch`. |
| `configSchema` | yes | JSON Schema for `connectors.<id>.config`, limited to the form subset below. `{type: 'object', properties: {}}` if there is nothing to set. |
| `actions` | yes | Map of action name to action. Names match `^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$`. |
| `start(ctx)` | yes | Called when the connector is enabled, at agent start, and after a config change. May be async. Must not throw for a bad config: report it in `status()` instead. |
| `stop()` | yes | Stop timers, close sockets, abort requests. Called before a restart, on disable, and at agent shutdown. Must finish within 5 seconds. |
| `status()` | yes | Returns `{state, message, details?}` synchronously. `state` is `starting`, `ready`, `stopped` or `error`. `message` is plain words or `null`. `details` is an optional small JSON object. The agent adds `since` and reports `disabled` itself when the connector is off. |
| `test` | no | `{action, arg, label}`: the Settings app shows a Test field labeled `label`. On submit it calls `action` with `{[arg]: <value>}` and shows the result. For ADO, enter a work item ID and see its title and project. `action` must be a read action. |

### Import from a file (Settings)

If a connector has a read action named `config.import` with `setup: true`, Settings shows **Import settings from a file** on its card. The user picks a `.json` file; Settings parses it, drops every key whose name looks like a secret (`pat`, `token`, `password`, `secret`, `key`), and calls the action with `{"file": <parsed JSON>}`. The action returns `{config, notes}`: `config` is the connector's settings with the import merged in, and `notes` is a list of plain-words remarks. Nothing is saved: Settings fills the form with `config` and the user reviews it and clicks Save.

If a connector has a read action named `config.fromUrl` with `setup: true`, Settings shows **Paste any link from <connector>** on its card. Settings calls the action with `{"url": <the pasted link>}`; it returns `{config, notes}` the same way as `config.import`, and Settings fills the form for review. Nothing is saved until the user clicks Save.

### Actions

| Field | Required | Meaning |
| --- | --- | --- |
| `title` | yes | Plain words, shown in logs and Settings. |
| `write` | yes | `true` if the action changes anything outside Workshop (push, comment, state change). The agent then requires `confirm: true` from the caller. |
| `agent` | no | `true` for a read action Tandem's agents may run through `/api/tools` and `/api/mcp` ([agent-api.md](agent-api.md), Tools for agents); must be `write: false`. `"ask"` for a write agents may ask for: it becomes a request in Approvals ([security.md](security.md), Approvals) and runs only when a person approves it or an always-allow rule covers it; must be `write: true`. Shown in the connector info. |
| `describe(args, ctx)` | no | For `agent: "ask"`: async, the request in plain words for the person approving it, as a list of lines, worked out from `args` now (read what you need; never trust text the agent wrote). Throw to say it cannot run as asked; Approvals shows the message and disables Approve. |
| `scope(args, ctx)` | no | For `agent: "ask"`: the resources the request touches, as short strings (Cloudflare: zones, `worker:<name>`, `pages:<project>`). An always-allow rule covers a request only when every scope is in the rule. Without it, a rule covers every call of the action. |
| `onReject(args, ctx, note)` | no | For `agent: "ask"`: called when a person rejects the request, to mark it rejected on your side. |
| `setup` | no | `true` for a read action that helps fix the connector's settings (for example importing an old settings file, or saying which connection a path uses). The agent runs it even while `status()` reports an error, so Settings can use it before the connector is set up. Must be `write: false`. Shown as `setup: true` in the connector info. |
| `argsSchema` | no | JSON Schema (subset in [README.md](README.md)) for `args`. The agent validates before calling `run`. |
| `run(args, ctx, meta)` | yes | Async. Returns JSON-serializable data, which becomes `result`. `meta.caller` is `"agent"` when an agent asked (through `/api/tools` or `/api/mcp`, or an always-allow rule ran it, with `meta.rule`), `"routine"` from a routine, and `"person"` otherwise (with `meta.approval` when it is an approved request), so an action can refuse agents or record who asked. |

Errors: throw an `Error`. To pick the HTTP status and code, set `err.status` (400 to 599) and `err.code` (one of the codes in [agent-api.md](agent-api.md)). The message is shown to the user, so write it in plain words and never include secrets, tokens or full URLs with credentials.

## `ctx`

The agent creates one `ctx` per start and passes the same object to `start` and every `run` until the next `stop`.

| Member | Meaning |
| --- | --- |
| `ctx.config` | The connector's config, validated, defaults filled in, frozen. |
| `ctx.env(name)` | Returns the value of environment variable `name`, or `undefined`. Only names that appear in `ctx.config` under a field marked `x-workshop-env` are readable; any other name throws. This is how a connector gets a PAT. Never log, store, emit or return the value. On Windows the agent looks the name up in the user's saved variables (`HKCU\Environment`) first, cached for a few seconds, then in its own environment, so a variable saved after Workshop started (for example with `workshop pat`) is seen without a restart. Read it each time it is needed rather than keeping a copy. |
| `ctx.secret(name)` | Async. The value of the secret `name` from this computer's secret store ([security.md](security.md), Secrets), or `undefined` when it is not saved. Only names that appear in `ctx.config` under a field marked `x-workshop-secret` are readable; any other name throws. Prefer this to `ctx.env` for new connectors: the value is not in every program's environment. Read it each time it is needed (the agent caches it for a minute); never log, store, emit or return it. |
| `ctx.requestApproval(action, args, {title, by})` | Async. Asks a person to approve one of this connector's own `agent: "ask"` actions (Cloudflare's `changes.propose` files its set this way). Resolves `{approval: {id, status, title}}`, or `{rule, result}` when an always-allow rule covered it and it already ran. `by` is `"agent"` or `"you"`. |
| `ctx.workMode()` | Whether work mode is on now. A connector meant only for a personal computer (Cloudflare) reports an error and refuses its actions while it is. |
| `ctx.log.info(msg, data?)`, `.warn`, `.error` | Writes to `~/.workshop/logs/` tagged with the connector id. The agent redacts the token and every `ctx.env` value it has handed out, but connectors must not pass them in the first place. |
| `ctx.storage.get(key)` | Async. The JSON value stored under `key`, or `undefined`. |
| `ctx.storage.put(key, value)` | Async. Stores a JSON value, atomically, in `~/.workshop/data/_connectors/<id>/<key>.json` (in the Workshop home, never the data folder). Keys match `^[a-z0-9][a-z0-9._-]{0,63}$`. Private to this connector. For the connector's own state only (settings it saved, sync cursors); content a person would want back goes in `ctx.dataDir`, working files in `ctx.scratch`. |
| `ctx.emit(event, payload)` | Sends a `connector` event on `/api/events` with `{id, event, payload}`. `event` matches `^[a-z][a-zA-Z0-9.-]{0,63}$`. Payload is JSON, under 64 KB, no secrets. |
| `ctx.statusChanged()` | Tells the agent to call `status()` again and send `connector-status`. |
| `ctx.signal` | An `AbortSignal` aborted when `stop()` is called. Pass it to `fetch`. |
| `ctx.home` | The Workshop home folder (read-only use, for example to find a workspace path from config). |
| `ctx.dataDir` | The data folder. Content a connector keeps for a person (something they wrote or would want back, like the Chat list) goes here, under the app it belongs to (`<dataDir>/chat/chats.json`), following the disk rules in [data-format.md](data-format.md): atomic writes, `600` files, never outside the folder. `null` only in tests. |
| `ctx.scratch` | This connector's working folder, `<dataDir>/.scratch/<id>/`. For files handed to another program for one run (a request for opencode, a 1:1 packet). Use one subfolder per kind and one folder per run: `<scratch>/<kind>/<run>/`. The agent removes a run folder 7 days after anything in it last changed, on start and every 6 hours. Workshop's apps never see it. `null` only in tests. |

## Rules

- **Outbound calls only to configured hosts.** A connector calls only hosts that come from its config (an ADO server URL, `127.0.0.1` for opencode). No telemetry, no update checks, no third-party CDNs.
- **Read-only by default.** Anything that changes an outside system is an action with `write: true`.
- **No secrets in config.** A secret is always an environment variable named by a field marked `x-workshop-env`, or a secret in this computer's store named by a field marked `x-workshop-secret`.
- **No shared state.** Connectors do not import each other or the agent's internals. They get everything through `ctx`.
- **Node standard library only,** unless the workstream brief allows a dependency.
- **Company specifics live in config.** No collection URLs, projects, teams or origins in code.

## Config schema and the settings form

The Settings app (WS4) builds each connector's form from `configSchema` alone, so the schema must stay inside a subset that maps to form controls. [schemas/config-form.schema.json](schemas/config-form.schema.json) is the meta-schema; `tests/check-contracts.mjs` checks every connector's `configSchema` against it.

| Schema | Form control |
| --- | --- |
| `type: "string"` | Text field. `format: "uri"` makes it a URL field. `x-workshop-multiline: true` makes it a text area. |
| `type: "string"` with `enum` | Select. `x-workshop-labels` (same length as `enum`) gives the option labels. |
| `type: "string"` with `x-workshop-models: true` | Select of the models opencode can use, as `provider/model` (the opencode connector's `chat.options`), with **Opencode's default** (blank) first. A saved model opencode no longer offers stays in the list, marked, so saving does not lose it. Without opencode connected, the select shows only the saved value and the default. |
| `x-workshop-page: "<page>"` on a top-level field | The Settings page the field is on (apps/settings/js/pages.js): `work-items`, `pull-requests`, `repos` and the like. Without it, or with a page Settings does not have, the field is on the connector's own page (`c-<id>` in the nav's Connectors group; Connections for ADO, Agents for opencode). A page that belongs to another connector shows the field only while that connector is installed. Each page saves only its own fields, on top of the config as it is now. `x-workshop-tab: "repos"` is the older name and still works. |
| `x-workshop-section: "<name>"` on a top-level field | Folds the field into a section with that name on its page, closed until opened (the ADO connector's team reports). An object in a section shows its fields directly. |
| `x-workshop-hosted: true` on any field | A paired hosted page may change this field (`PUT /api/connectors/<id>/config`). Unmarked fields change only from the agent's own origin. Never mark a field that names a server, a command, a file to read, or an environment variable. Settings (7.19.0) draws marked fields editable on a hosted page and the rest greyed out. |
| `x-workshop-optional: true` on an `x-workshop-env` or `x-workshop-secret` field | The connector works without it. Settings shows it as Optional instead of warning that it is missing (Tokens & sign-ins, All connections, the form). |
| `x-workshop-advanced: true` | An expert setting most people never change. Settings folds it under Advanced, even a token name that would otherwise stay in view (Settings 7.22.0). |
| `type: "string"` with `x-workshop-env: true` | Environment variable name field. The form shows the name and whether it is set (from `env` in `GET /api/connectors/<id>/config`). There is no field for the value. |
| `type: "string"` with `x-workshop-secret: true` | Secret name field. The form shows whether a secret by that name is saved and when it expires (from `secrets` in `GET /api/connectors/<id>/config`), with **Add token** / **Replace** (agent 1.17.0), which opens a dialog that saves the value straight into the secret store and fills in the name. `x-workshop-secret-kind` (`token`, `key-file` or `password`) decides what the dialog asks for. A token pasted into the name field itself is moved into the store when Settings saves. |
| `type: "integer"` or `"number"` | Number field, with `minimum` and `maximum`. |
| `type: "boolean"` | Checkbox or switch. |
| `type: "array"` of strings | List of text fields with add and remove. |
| `type: "array"` of objects | Repeating group (a table or a list of cards) with add and remove. |
| `type: "object"` | Fieldset. Nesting is limited to 3 levels. |

Every property has a `title`. `description` becomes help text. `default` fills new forms. Properties appear in the order written. `required` marks required fields. Every object sets `additionalProperties: false`.

Example (ADO, abbreviated; full example in [examples/config-form.ado.json](examples/config-form.ado.json)):

```json
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "connections": {
      "type": "array",
      "title": "Connections",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["name", "serverUrl", "collection", "patEnv"],
        "properties": {
          "name": {"type": "string", "title": "Name"},
          "serverUrl": {"type": "string", "format": "uri", "title": "Server URL"},
          "collection": {"type": "string", "title": "Collection"},
          "project": {"type": "string", "title": "Project"},
          "patEnv": {"type": "string", "title": "PAT environment variable", "x-workshop-env": true, "default": "ADO_PAT"}
        }
      }
    }
  }
}
```

## Lifecycle

1. Agent start: load every `connectors/*/index.mjs`, check exports. A broken module is listed with `state: "error"` and a message; it never stops the agent.
2. For each enabled connector: validate its config (fill defaults), build `ctx`, call `start(ctx)`.
3. Config change (`PUT /api/connectors/<id>/config`): `stop()`, abort `ctx.signal`, new `ctx`, `start(ctx)`.
4. Disable (`PUT /api/config`): `stop()`. Status becomes `disabled`.
5. Agent shutdown: `stop()` on every running connector.

Every status change sends `connector-status` on the event stream.
