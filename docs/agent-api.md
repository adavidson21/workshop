# Agent HTTP API

Version: **`api: 1`**. Implemented by the Workshop agent (WS1) and by `tests/mock-agent.mjs`. Both must pass `tests/contract/`.

## Basics

- Base URL: `http://127.0.0.1:<port>` (default port `4380`, from [config.md](config.md)). The agent binds `127.0.0.1` only.
- Bodies are JSON (`application/json; charset=utf-8`), except the event stream and static files.
- Every `/api/*` response sends `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- Body limits: `10 MB` for `PUT /api/data/...`, `64 MB` for `PUT /api/files/...` (whose decoded `content` may be at most 10 MB, see Files), `1 MB` for every other body. Larger bodies get `413`.
- Clients ignore response fields they do not know.

### Errors

Every error is a 4xx or 5xx status with this body ([schemas/error.schema.json](schemas/error.schema.json)):

```json
{"error": "That collection changed since you loaded it. Reload and try again.", "code": "conflict"}
```

`error` is plain words a person can read. `code` is one of:

| Code | Status | Meaning |
| --- | --- | --- |
| `bad_request` | 400 | Malformed JSON, bad name, or a body that fails its schema. |
| `invalid_config` | 400 | A config change fails the config schema or the connector's `configSchema`. |
| `confirm_required` | 400 | A write action was called without `confirm: true`. |
| `downgrade` | 400 | A data put tried to lower the collection's `version`. |
| `unauthorized` | 401 | Missing or wrong token, or a write without the token header. |
| `forbidden` | 403 | Foreign `Host` or `Origin`, or hosted mode is off. |
| `local_only` | 403 | Only the agent's own origin may do this. |
| `not_found` | 404 | No such connector, action or route, or a delete of a missing file. Reading a collection or file that does not exist is not an error (`200` with `null`). |
| `method_not_allowed` | 405 | Wrong method for the route. |
| `conflict` | 409 | The data `rev` or file `mtime` is stale, or a file to create already exists. The body also has `current`. |
| `too_large` | 413 | The body is over the limit. |
| `disabled` | 503 | The connector is not enabled. |
| `unavailable` | 503 | The connector is enabled but not ready (starting, or in error). |
| `internal` | 500 | Anything else. The message never includes secrets or stack traces. |

## Security

### Host and Origin

- **Host.** The agent answers only when `Host` is `127.0.0.1:<port>` or `localhost:<port>`. Anything else gets `403 forbidden`. This blocks DNS rebinding.
- **Origin.** A request with an `Origin` header is refused with `403 forbidden` unless the origin is the agent's own (`http://127.0.0.1:<port>` or `http://localhost:<port>`), or `features.hostedMode` is on, `features.workMode` is off and the origin is in `allowedOrigins`.
- **CORS** is sent only for an allowed hosted origin: `Access-Control-Allow-Origin: <that origin>` (never `*`), `Vary: Origin`. Preflight (`OPTIONS`) answers `204` with `Access-Control-Allow-Methods: GET, PUT, POST, DELETE`, `Access-Control-Allow-Headers: Content-Type, X-Workshop-Token, X-Workshop-Client`, `Access-Control-Allow-Private-Network: true`, `Access-Control-Max-Age: 600`. No credentials are allowed cross-origin; hosted pages use the header token.

### Token

One random token per install, in `~/.workshop/token`. It never appears in logs or in any response except `GET /api/session` and the pair page.

| How a request carries it | Accepted on |
| --- | --- |
| Cookie `workshop_token` (HttpOnly, SameSite=Strict, Path=/) | `GET` requests from the agent's own origin, or with no `Origin` header |
| Header `X-Workshop-Token: <token>` | Every request. **Required on every `PUT`, `POST` and `DELETE`.** |
| Query `?token=<token>` | `GET /api/events` only, for `EventSource` from a hosted page, which cannot set headers |

Everything under `/api/` needs the token except `GET /api/health`.

**Getting the cookie.** The agent's launcher opens `http://127.0.0.1:<port>/?token=<token>`. On any non-API `GET` with a correct `token` query, the agent sets the cookie (`Max-Age` one year) and answers `303` to the same URL without `token`. A wrong token gets no cookie and no error page detail.

**Getting the header token.** A page on the agent's own origin calls `GET /api/session` (the cookie authenticates it) and sends the returned token as `X-Workshop-Token`. Hosted pages get it by pairing ([run-modes.md](run-modes.md)).

### Client id

Writers may send `X-Workshop-Client: <id>` (letters, digits, `_` and `-`, up to 64). The agent copies it into the `data` and `file` events, so a window can ignore events caused by its own writes.

## Endpoints

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | none | Is this the agent, and which API version |
| `GET /api/session` | cookie (own origin) | The token for the header |
| `GET /pair?origin=<origin>` | cookie | Hosted pairing page (HTML) |
| `GET /api/apps` | token | Installed apps |
| `GET /api/doctor` | token, own origin only | The health check: `{ok, lines}`, the parts of `workshop doctor` the agent can see itself: Node, its version and port, the data folder, start at login, connectors (Settings, General) |
| `POST /api/update-terminal` | header token, own origin only | Open a terminal window running `workshop update --restart` (Settings, Update) |
| `GET /api/data/<app>` | token | Collections of one app |
| `GET /api/data/<app>/<collection>` | token | Read a collection |
| `PUT /api/data/<app>/<collection>` | header token | Write a collection |
| `GET /api/files/<app>` | token | List an app's files |
| `GET /api/files/<app>/<folder>` | token | List the files under a folder |
| `GET /api/files/<app>/<path>` | token | Read a file |
| `PUT /api/files/<app>/<path>` | header token | Create or replace a file |
| `DELETE /api/files/<app>/<path>` | header token | Move a file to the trash |
| `GET /api/storage` | token | What is stored where: sizes, counts and paths, never contents (Settings, Data) |
| `POST /api/storage/readable` | header token | Make the readable copy of the data folder |
| `POST /api/storage/delete` | header token, own origin only | Delete one old copy the storage report lists, the trash or the backups (Settings, Data) |
| `GET /api/connectors` | token | All known connectors |
| `GET /api/connectors/<id>` | token | One connector |
| `POST /api/connectors/<id>/<action>` | header token | Run an action |
| `GET /api/connectors/<id>/config` | token | A connector's config, form schema, env status |
| `PUT /api/connectors/<id>/config` | header token, own origin only | Change a connector's config |
| `GET /api/config` | token | Public view of `config.json` |
| `PUT /api/config` | header token, own origin only | Change features, origins, connector on/off, port |
| `GET /api/events` | token (cookie, header or query) | Server-sent event stream |
| `GET /api/tools` | agent token, no `Origin` | What agents may use (Tools for agents) |
| `POST /api/tools/<id>/<action>` | agent token, no `Origin` | Run a read, or ask for a change |
| `GET /api/tools/approvals/<id>` | agent token, no `Origin` | Where a change an agent asked for stands |
| `POST /api/mcp` | agent token, no `Origin` | Workshop as an MCP server for opencode (MCP for agents) |
| `GET /api/approvals` | token | Changes waiting for a person, and recent decisions (Approvals) |
| `GET /api/approvals/<id>`, `POST /api/approvals/<id>` | token | Read one; approve (with its digest) or reject |
| `GET /api/approvals/rules`, `DELETE /api/approvals/rules/<id>` | token (DELETE: own origin) | Always-allow rules |
| `GET /api/activity` | token | The activity log (Activity) |
| `GET /api/ai`, `PUT /api/ai/access/<area>`, `POST /api/ai/connect/<app>` | token (PUT, POST: own origin) | Connected AI |
| `GET /api/ship[?product=]`, `PUT /api/ship/flows/<slug>`, `POST /api/ship/runs`, `PUT /api/ship/runs/<id>`, `PUT /api/ship/seen` | token | Ship check |
| `GET /api/routines`, `PUT /api/routines`, `POST /api/routines/<id>/run` | token (PUT, run: own origin) | Routines |

Names in paths: `<app>` and connector `<id>` match `^[a-z][a-z0-9-]{0,39}$`. Action names match `^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$` (for example `sync`, `workitem.get`). Anything else gets `400 bad_request`, except an unknown well-formed name, which gets `404 not_found`.

Collection names and file paths ([data-format.md](data-format.md), Names) are made of segments matching `^[a-z0-9][a-z0-9-]{0,39}$` (they may start with a digit; app ids may not), sent as path segments with a plain `/` between them:

- `<collection>` is 1 to 4 segments: `/api/data/receipts/entries/person-one/2026` or `/api/data/receipts/metrics/person-one/2026-10`.
- `<path>` is 1 to 4 segments, the last ending in `.md`, `.json`, `.png`, `.jpg`, `.jpeg`, `.gif` or `.webp`: `/api/files/receipts/summaries/person-one/2026-h2.md`.
- `<folder>` is 1 to 3 segments with no extension: `/api/files/receipts/summaries/person-one`.

The agent checks the path as the client sent it, before any normalization, one segment at a time, each segment percent-decoded on its own. A segment that is empty (`//`, a trailing `/`), `.` or `..` (raw or encoded as `%2e`), contains `/` or `\` once decoded (`%2F`, `%5C`), or otherwise breaks the name rules gets `400 bad_request`. So does a path with more than 4 segments after the app, a drive letter or any absolute form. A path that, after following symbolic links and junctions, leads outside the data folder also gets `400 bad_request`, whether or not the file exists.

### `GET /api/health`

No token. Schema [health](schemas/health.schema.json), example [health.ok.json](examples/health.ok.json).

```json
{"app": "workshop-agent", "api": 1, "version": "0.1.0", "site": "https://workshop.example.org"}
```

Check `app` before trusting anything else at that address. `site` (agent 1.5.0) is Workshop's own site from `shared/site.js`; Tandem's `/dashboard` uses it to open Dispatch without naming a domain.

### `GET /api/session`

Cookie only, from the agent's own origin (or no `Origin`). From any other origin: `403 forbidden`. Schema [session](schemas/session.schema.json), example [session.ok.json](examples/session.ok.json).

```json
{"api": 1, "token": "3f9c...", "agentOrigin": "http://127.0.0.1:4380"}
```

### `GET /pair?origin=<origin>`

HTML, not JSON. See [run-modes.md](run-modes.md), Pairing.

| Situation | Status |
| --- | --- |
| No agent cookie | `401`, page says to open Workshop on this computer first |
| `features.workMode` on, `features.hostedMode` off, or origin not in `allowedOrigins`, or `origin` missing or malformed | `403`, page says which |
| Allowed | `200`, page with the origin, an Allow button and the pairing script |

Every pair response sends `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`.

### `GET /api/apps`

Apps found in `apps/*/app.json`, ordered by `order` then `name`. Schema [apps-response](schemas/apps-response.schema.json), example [apps-response.two-apps.json](examples/apps-response.two-apps.json).

```json
{"apps": [{"base": "/apps/tasks/", "manifest": {"manifestVersion": 1, "id": "tasks", "name": "Tasks", "version": "3.0.0", "icon": "icon.svg", "entry": "index.html"}}]}
```

`base` is where the agent serves that app's folder. A folder whose `app.json` fails [schemas/app.schema.json](schemas/app.schema.json), or whose `id` does not match the folder name, is skipped and logged.

For hosted and browser modes, the static site carries `apps/registry.json` with the same shape, written when the site is published (WS7). The agent never reads it.

### `GET /api/app-switches`

Every app with its on/off switch (docs/apps.md). Schema [app-switches](schemas/app-switches.schema.json), example [app-switches.work-mode.json](examples/app-switches.work-mode.json). Every app comes from `apps/` (`separate` is always false since apps in their own repos ended in Nov 2026). In work mode, `inWorkshop` says whether the pinned copy has the app. `areas` lists the areas ([apps.md](apps.md), Areas); each app has `own` (its own switch) and `area` (the area that has it off, or `""`), and `on` is true only when both allow it.

### `PUT /api/app-switches/<id>`

Body `{"on": true}` or `{"on": false}`. Workshop on this computer only (`403 local_only` from a paired site). Saves the switch in `<home>/apps.json` and, in work mode, rebuilds the pinned copy from what is on this computer. Answers like `GET`, plus `changed` (the id) and `download`: the command to run when an app turned on in work mode is not downloaded yet, else `null`. The agent never downloads anything itself. `400` for Home and Settings (always on), an app turned on while its area is off, or a bad body, `404` for an unknown app.

### `PUT /api/app-areas/<id>`

Body `{"on": true}` or `{"on": false}`. Workshop on this computer only (`403 local_only` from a paired site). Saves the area in `<home>/apps.json` (the apps' own switches are kept) and, in work mode, rebuilds the pinned copy. Answers like `GET /api/app-switches`, plus `changed` (the area id) and `download: null`. `400` for a bad body, `404` for an unknown area.

### `POST /api/update-terminal`

No body. Workshop on this computer only (`403 local_only` from a paired site). Opens a terminal window you can see, running `workshop update --restart` with this agent's Node and checkout, and answers `{ok: true, command}`. The agent runs no git itself: the update runs in that window, as if you had typed it ([security.md](security.md)). Windows (PowerShell) and macOS (Terminal) only; elsewhere `503 unavailable`, and Settings shows the command to copy. `500 internal` when the window could not be opened.

### `GET /api/data/<app>`

Lists every collection of the app, nested ones included, sorted by name. Only collection files are listed ([data-format.md](data-format.md), What is a collection); other files, damaged files and names that break the rules are left out (damaged files are logged). Schema [data-list](schemas/data-list.schema.json), example [data-list.tasks.json](examples/data-list.tasks.json).

```json
{"app": "tasks", "collections": [{"collection": "tasks", "schema": "tasks.tasks", "version": 2, "rev": 14, "updatedAt": "2026-10-18T13:02:11.000Z", "items": 42}]}
```

An app with no data returns an empty list, not `404`.

### `GET /api/data/<app>/<collection>`

Returns the envelope ([data-format.md](data-format.md), schema [data-envelope](schemas/data-envelope.schema.json)). A collection that was never written gets `200` with the body `null`: not written yet is a normal answer for a feature no one has used, so it is not reported as a failed request. (Before agent 1.1.0 it was `404 not_found`; the SDK reads both as `null`.)

### `PUT /api/data/<app>/<collection>`

Body: the full envelope. `rev` in the body is the revision the writer started from (`0` to create).

The agent:

1. Checks the body against [data-envelope](schemas/data-envelope.schema.json), that `schema` is `<app>.<collection>` (the full nested name), and that item `id`s are unique. Failure: `400 bad_request`. A file at that path that is not a collection (a damaged collection, or a plain `.json` file written through the files API) is never written over: `500 internal` for a file that cannot be read as a collection.
2. Compares `rev` with the stored revision (`0` if none). Different: `409 conflict` with the stored envelope as `current` ([data-conflict](schemas/data-conflict.schema.json)), or, if nothing is stored, an empty envelope with `rev: 0`. No partial writes.
3. Refuses a lower `version` than the stored one: `400 downgrade`. On a higher `version`, keeps a copy of the stored file at `<dataDir>/.backups/<yyyy-mm-dd>/<app>/<collection>.v<old version>.json` before writing ([data-format.md](data-format.md), Migrations).
4. Sets `rev` to the stored revision plus 1 and `updatedAt` to now (ISO 8601, UTC), whatever the body said. Never changes `items`, `deleted` or `meta`.
5. Writes `<dataDir>/<app>/<collection>.json` atomically (temp file, then rename), creating subfolders for nested names, then sends a `data` event.

Response `200` ([data-put-response](schemas/data-put-response.schema.json)):

```json
{"rev": 15, "updatedAt": "2026-10-18T13:05:00.000Z"}
```

Apps write only their own collections. The one shared collection is the people directory (`settings/people`), which every app changes through the SDK's `ws.people` ([people.md](people.md)). Any app may read another app's collections (for example Home reading tasks from Tasks). The agent cannot tell apps apart, so this is a rule for app code, enforced in review and by the SDK (`data.put` has no `app` option).

## Files

For app files that are not envelopes, such as Markdown summaries, a JSON file another tool reads, or an image a note shows. Files live in the data folder next to the app's collections: `<dataDir>/<app>/<path>`. Rules shared with collections are in [data-format.md](data-format.md), Data folder.

- **Extensions:** text files `.md` and `.json`; images `.png`, `.jpg`, `.jpeg`, `.gif` and `.webp`. Anything else gets `400 bad_request`. SVG is not allowed: it can carry script.
- **Text:** content is UTF-8 text. A `.json` file's content must parse as JSON (`400 bad_request` otherwise). A `.md` file's content is not checked.
- **Images:** content is the file's bytes in base64 (RFC 4648, standard alphabet with padding, no line breaks), and the body and every file response carry `"encoding": "base64"`. Text files never carry `encoding`; a write that sends it for a text file, or leaves it out for an image, gets `400 bad_request`, as does content that is not valid base64. The bytes must start the way their type does (PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, GIF `GIF87a` or `GIF89a`, WebP `RIFF` then `WEBP` at byte 8), or `400 bad_request`, so a page saved as `.png` is refused. Images are only ever returned inside JSON, never served as files, so no page on the agent's origin can show or run one directly.
- **Size:** at most 10 MB (10,485,760 bytes of UTF-8 text, or of decoded image bytes) per file. A larger `content` gets `413 too_large`; reading a file that grew past that outside Workshop also gets `413 too_large` (it is still listed).
- **Modified time:** `mtime` is the file's modified time in whole milliseconds since 1970 (UTC), as the file system reports it, rounded down. Every response that describes a file carries it. After every write the agent makes sure the new `mtime` differs from the one before (if the clock or the file system would give the same value, it sets the time 1 ms later), so an `mtime` you read always names one version of the file.
- **Not collections:** the files API never reads, writes, lists or trashes a collection file, and refuses `.json` content that is an envelope for its own path. Both get `400 bad_request`. Use the data API for those.
- **Who:** the same as `/api/data`. Any page with the token, including a paired hosted origin, may list and read any app's files and write and trash files. As with data, apps write only their own app's files; the SDK enforces that.

### `GET /api/files/<app>` and `GET /api/files/<app>/<folder>`

Lists the app's files, or the files under one folder, at every depth, sorted by `path`. Paths are relative to the app folder and use `/`. A missing app or folder gives an empty list, not `404`. Schema [file-list](schemas/file-list.schema.json), example [file-list.summaries.json](examples/file-list.summaries.json).

```json
{"app": "people", "files": [{"path": "summaries/person-one/2026-h2.md", "mtime": 1792937100000, "size": 61}]}
```

### `GET /api/files/<app>/<path>`

Schema [file](schemas/file.schema.json), examples [file.summary.json](examples/file.summary.json) and [file.image.json](examples/file.image.json). A missing file gets `200` with the body `null` (before agent 1.1.0, `404 not_found`; the SDK reads both as `null`). Deleting a missing file is still `404 not_found`. `size` is the file's size in bytes.

```json
{"app": "people", "path": "summaries/person-one/2026-h2.md", "mtime": 1792937100000, "size": 61, "content": "# Person One, 2026 H2\n"}
```

### `PUT /api/files/<app>/<path>`

Body ([file-put](schemas/file-put.schema.json), examples [file-put.create.json](examples/file-put.create.json) and [file-put.image.json](examples/file-put.image.json)): `content`, `encoding: "base64"` for an image, and exactly one of:

- `"mtime": <the mtime you read>` to replace a file. If the file's `mtime` is different, or the file is gone, the agent answers `409 conflict` with `current`: the file as it is now ([file](schemas/file.schema.json)), or `null` if it does not exist.
- `"create": true` to create a file that must not exist yet. If it exists, `409 conflict` with `current` set to it.

```json
{"content": "# Person One, 2026 H2\n", "create": true}
```

Conflict body: [file-conflict](schemas/file-conflict.schema.json), examples [file-conflict.changed.json](examples/file-conflict.changed.json), [file-conflict.exists.json](examples/file-conflict.exists.json), [file-conflict.gone.json](examples/file-conflict.gone.json). No partial writes.

On success the agent writes atomically (temp file, then rename), creating folders as needed, sends a `file` event, and answers `200` ([file-put-response](schemas/file-put-response.schema.json)):

```json
{"app": "people", "path": "summaries/person-one/2026-h2.md", "mtime": 1792937160000, "size": 61}
```

### `DELETE /api/files/<app>/<path>`

Moves the file to the trash, `<dataDir>/.trash/<app>/<path without extension>.<stamp>.<ext>` ([data-format.md](data-format.md), Trash). Never removes it. Optional query `?mtime=<the mtime you read>`: if the file's `mtime` is different, `409 conflict` with `current` and nothing moves. A missing file gets `404 not_found`. Sends a `file` event with `mtime: null`. Response `200` ([file-delete-response](schemas/file-delete-response.schema.json)):

```json
{"app": "people", "path": "summaries/person-one/2026-h2.md", "trash": ".trash/receipts/summaries/person-one/2026-h2.20261025T140500123Z.md"}
```

### `GET /api/storage`

What Workshop keeps, by place, for Settings' Data page and `workshop doctor`: `dataDir`; `loose` (the data folder's permission bits as text when other users on the computer can read it, `false`, or `null` on Windows); `synced` (the sync tool whose folder holds the data folder, such as `"OneDrive"`, or `null`); `data`, `trash` and `backups` (`{bytes, files, modified}` or `null`); `leftovers` (old copies Workshop no longer uses, each `{id, what, path, size}`); `oldNames` (app folders still under their old name); `readableCopy` (`{path, modified}` or `null`). Reads sizes and dates only.

### `POST /api/storage/readable`

Makes the readable copy ([data-format.md](data-format.md), Readable without Workshop) and answers `{dir, apps, collections, files}`. Body: `{}`. One at a time: a second call while one runs gets the same result. Writes only inside `<dataDir>/Readable copy/`.

### `POST /api/storage/delete`

Body `{"id": "<id>"}`: one of the `leftovers` ids from `GET /api/storage`, `"trash"` or `"backups"`. Deletes that path and answers `{deleted: <path>}`; any other id is `400 bad_request`. Own origin only, so a hosted page cannot delete anything. Settings asks before calling it. This and Start over (below) are the only ways anything in the data folder or the Workshop home is deleted, apart from `.scratch` working files.

### `GET /api/reset` and `POST /api/reset` (Start over)

Deletes some or all apps' data, and Tandem's work items if asked, after saving it all to a zip. Settings, Data (Start over) and `workshop reset` use it. Own origin only (`403 local_only` from a hosted page), never through `/api/tools`, and every step is there so it cannot happen by accident:

- **`GET`** answers the plan and a ticket: `apps` (`[{id, name, folder, bytes, files}]`, every app with its data folder size), `tandem` (`{available, workspace, items}` when the opencode connector is on and ready, else `{available: false, why}`), `dataDir`, `backupDir` (beside the data folder, or the home folder when that is not writable), `running`, `last` (what the last reset did, or `null`), `phrases` (`everything`, `one`, `many` with `{n}`, `workOnly`), `ticket` and `waitMs` (10000). Each `GET` replaces the ticket.
- **`POST`** body `{apps: [<id>] | "all", tandem: boolean, phrase, ticket}`. `phrase` must be exactly what the pick asks for: `"delete everything"` (every app), `"delete 1 app"`, `"delete <n> apps"`, or `"delete work items"` (only Tandem). The ticket must be at least `waitMs` old, under 15 minutes old and unused. Anything else is `400 bad_request` and deletes nothing; `tandem: true` without the connector is `503 unavailable`; a second reset while one runs is `409 conflict`.
- **What goes.** For each picked app: its folder (and its folder under an old name), its trash, its backups and its readable copy folder. For every app: those whole, plus `.scratch`. Never the data folder's README, top-level files, or folders that are not apps. With `tandem`: the connector's `work.reset` action (`connectors/opencode/README.md`).
- **Order.** Sends `reset` `{state: "started"}` (pages stop writing; data and file writes get `503 unavailable` until it ends). Writes `Workshop backup <yyyy-mm-dd hhmm>.zip` (600, with a `README.txt` saying how to put it back) in `backupDir`, reads every entry back and checks its CRC, and stops with nothing deleted if that fails. Then Tandem's items, then the app data. Sends `reset` `{state: "done"}` or `{state: "failed"}`; every page reloads.
- **Answer** (also `last` afterwards): `{at, everything, apps: [{id, name, folder}], backup: {path, bytes, files}, tandem: {workspace, removed, kept, failed, stopped} | null, failed: [<path: why>]}`.

### `GET /api/connectors` and `GET /api/connectors/<id>`

Every connector in `connectors/*/index.mjs`, enabled or not. Schemas [connectors-response](schemas/connectors-response.schema.json), [connector-info](schemas/connector-info.schema.json). Example [connectors-response.mixed.json](examples/connectors-response.mixed.json).

```json
{"connectors": [{"id": "ado", "name": "Azure DevOps", "version": "1.0.0", "enabled": true,
  "status": {"state": "ready", "message": null, "since": "2026-10-18T13:00:00.000Z"},
  "actions": [{"name": "workitem.get", "title": "Get a work item", "write": false}],
  "test": {"action": "workitem.get", "arg": "id", "label": "Work item ID"}}]}
```

`status.state` is one of `disabled`, `stopped`, `starting`, `ready`, `error`. A connector that is not enabled always reports `disabled`.

### `POST /api/connectors/<id>/<action>`

Body ([connector-call-request](schemas/connector-call-request.schema.json)):

```json
{"args": {"id": 41207}, "confirm": false}
```

- `args` defaults to `{}`. If the action has an `argsSchema`, the agent validates `args` first (`400 bad_request`).
- An action with `write: true` changes something outside Workshop. It needs `"confirm": true`, which the app sends only after the user clicked something that says what will happen. Without it: `400 confirm_required`.
- Not enabled: `503 disabled`. Enabled but not `ready`: `503 unavailable`.
- An error thrown by the action becomes `{error, code}`, with the status and code from the error if it has them (see [connector.md](connector.md)), else `500 internal`.

Response `200` ([connector-call-response](schemas/connector-call-response.schema.json)):

```json
{"result": {"id": 41207, "title": "Fix login timeout", "type": "Bug", "project": "Web", "connection": "work"}}
```

### `GET /api/connectors/<id>/config`

Schema [connector-config](schemas/connector-config.schema.json), example [connector-config.ado.json](examples/connector-config.ado.json).

```json
{"id": "ado", "schema": {"type": "object", "properties": {}}, "config": {}, "env": {"ADO_PAT": {"set": true}}}
```

- `schema` is the connector's `configSchema`, enough to build its settings form ([connector.md](connector.md)).
- `config` is the stored config with schema defaults filled in.
- `env` has one entry per environment variable *named* in `config` (every value of a field marked `x-workshop-env`). It says only whether the variable is set and not empty. **The value is never returned, logged, or written anywhere.**
- `secrets` has one entry per secret *named* in `config` (every value of a field marked `x-workshop-secret`): `{set, store, expires, daysLeft}` from `~/.workshop/secrets.json`, the list `workshop secret set` keeps. The store is not read for this, and **the value is never returned.**
- `env` entries may also have `stored: true`, `secret` and the expiry fields when the variable's token was saved from Settings (agent 1.17.0, Secrets below).
- `PUT` from Workshop on this computer moves a token pasted into a name field (`x-workshop-secret` or `x-workshop-env`) into the secret store first, and saves its name instead.

### Secrets (Tokens & sign-ins, agent 1.17.0)

Settings, Connections & approvals, **Tokens & sign-ins** uses these. A value goes in once and never comes back out. All but `GET /api/secrets` and the callback are local only (`local_only` from a hosted page) and need the `X-Workshop-Token` header.

| Method and path | What it does |
|---|---|
| `GET /api/secrets` | `{store, platform, secrets: [{name, set, store, expires, daysLeft, saved, note, usedBy}], uses: [{connector, connectorName, enabled, path, title, kind, secretKind, name, env, saved, envSet}], signins: [{id, name, host, secret, signedIn}]}`. Names and dates only. |
| `POST /api/secrets` | `{name, kind, value, expires?, note?}` or `{env, kind, value, ...}` (saved as `env-<name>`, which connectors get for that variable). `kind`: `token` (default), `password` or `key-file` (the Google key file's text, cut down as `workshop secret set --from-file` does). Answers `{ok, name, secret: {set, store, expires, daysLeft}}`; 400 says what is wrong with the value, without repeating it. Connectors that name the secret start again. |
| `DELETE /api/secrets/<name>` | Removes it from the store and from `secrets.json`. |
| `POST /api/signin/mcp/<id>` | Starts an MCP server's sign-in (`auth: "oauth"`): `{url, host}`, the page to open. Names the server's sign-in key first if it has none. |
| `POST /api/signout/mcp/<id>` | Deletes the sealed tokens and the key. |
| `GET /oauth/callback` | Where the server's sign-in page sends the browser back. Only a sign-in started above, within 10 minutes, is accepted; it answers with a page that says what happened. |

- Works whether or not the connector is enabled.

### `PUT /api/connectors/<id>/config`

Body ([connector-config-put](schemas/connector-config-put.schema.json)):

```json
{"config": {"connections": [{"name": "work", "serverUrl": "https://ado.example.com", "collection": "Main", "project": "Web", "patEnv": "ADO_PAT"}]}}
```

From a hosted origin, only fields the connector marks `x-workshop-hosted: true` may change ([connector.md](connector.md), Config schema and the settings form). A request that changes any other field answers `403 local_only`, names the fields in `error`, and saves nothing. A connector config names servers, commands and environment variables, so a script on a hosted origin that could change those could point a connector at another server, run another command, or send it any environment variable. Fields such as a folder or a polling interval do none of that and can be marked.

The agent validates `config` against the connector's `configSchema` (unknown keys are rejected: `400 invalid_config`), saves it to `config.json`, and if the connector is enabled, calls `stop()` then `start(ctx)` with the new config. Response: the same shape as `GET`.

### `GET /api/config`

The public view of `config.json` ([config.md](config.md), schema [config-public](schemas/config-public.schema.json)). Never includes the token or connector configs.

### `PUT /api/config`

Own origin only: from a hosted origin, `403 local_only`. Body ([config-patch](schemas/config-patch.schema.json)), every field optional:

```json
{"features": {"hostedMode": true}, "allowedOrigins": ["https://work.example.org"], "connectors": {"ado": {"enabled": true}}}
```

`dataDir` may also be sent ([examples/config-patch.data-dir.json](examples/config-patch.data-dir.json)).

- `features` and `connectors` merge into what is there. `allowedOrigins` replaces the list.
- Enabling a connector starts it; disabling stops it. Each change sends a `connector-status` event.
- A `port` or `dataDir` change is saved and takes effect on restart; `restartRequired` is `true` if the new value differs from what the agent is using. `dataDir` must be an absolute path outside the Workshop home ([config.md](config.md), Data folder), else `400 invalid_config`.

Response ([config-put-response](schemas/config-put-response.schema.json)):

```json
{"config": {"configVersion": 1, "port": 4380, "dataDir": "/Users/alex/Workshop", "allowedOrigins": [], "features": {"startAtLogin": false, "hostedMode": false}, "connectors": {}, "home": "/Users/alex/.workshop"}, "restartRequired": false}
```

### `GET /api/events`

Server-sent events (`Content-Type: text/event-stream`, `Cache-Control: no-store`). One stream carries everything. Every event's `data` is one line of JSON. Schema [event](schemas/event.schema.json) (each example is `{"event": <name>, "data": <payload>}`).

| Event | Payload | When |
| --- | --- | --- |
| `hello` | `{"api": 1, "version": "0.1.0"}` | First, on every connection |
| `data` | `{"app", "collection", "rev", "updatedAt", "client"}` | After every successful data put. `client` is the writer's `X-Workshop-Client`, or `null`. Also when a collection file changes outside Workshop, with `rev`, `updatedAt` and `client` all `null` (see below). |
| `file` | `{"app", "path", "mtime", "client"}` | After every successful file put (`mtime` is the new one) and delete (`mtime` is `null`). `client` as for `data`. Also when a file changes outside Workshop, with `client: null`. |
| `connector` | `{"id", "event", "payload"}` | A connector called `ctx.emit(event, payload)` |
| `connector-status` | `{"id", "status"}` | A connector's status changed (enabled, disabled, started, stopped, error, `ctx.statusChanged()`) |
| `config` | `{"changed": ["features", "allowedOrigins", "connectors", "port", "dataDir"]}` | After `PUT /api/config` or a connector config change (`"connector:<id>"`) |
| `reset` | `{"state": "started" \| "done" \| "failed"}` | Start over (`POST /api/reset`). On `started` the SDK stops this page's writes; on `done` or `failed` every page reloads. |

Wire format:

```
event: data
data: {"app":"tasks","collection":"tasks","rev":15,"updatedAt":"2026-10-18T13:05:00.000Z","client":"w-7f3a"}

```

- A comment line (`: ping`) every 15 seconds keeps proxies from closing the stream.
- No replay. After a reconnect, clients refetch what they show.
- Event payloads never contain collection or file contents, or secrets. Clients fetch data with `GET`.

### Changes made outside Workshop

The agent watches the data folder while it runs. When a collection or file is changed, added or removed by anything other than the agent itself (an editor, a script, a sync tool), it sends:

- a `data` event for a collection file: `{"app", "collection", "rev": null, "updatedAt": null, "client": null}` ([example](examples/event.data-external.json));
- a `file` event for any other `.md` or `.json` file: `{"app", "path", "mtime", "client": null}`, with the new `mtime`, or `null` if it was removed ([example](examples/event.file-external.json)).

A removed `.json` file is reported as whichever it was last known to be. Rules:

- **It means "re-read".** The event never carries contents. A client that shows that collection or file reads it again and merges, as for any other write. `rev` is `null` because a hand edit may not have changed it.
- **Debounce.** The agent waits until a path has had no change for 300 ms, then sends one event for it. A burst of saves (an editor writing a temp file and renaming it) gives one event. Expect the event within about a second of the last change.
- **Not for its own writes.** Changes the agent made itself (puts, trash moves, backups, the copy from `~/.workshop/data`) do not cause a `client: null` event; they already sent their own.
- **Only what Workshop sees.** Paths it ignores ([data-format.md](data-format.md), What Workshop ignores), including `.trash/`, `.backups/` and `*.tmp`, send nothing.
- **Best effort.** If the operating system drops watch notifications (for example on some network drives), events can be missed. Clients still refetch after a reconnect, and the folder backend's 5-second check covers browser mode.

## Tools for agents

Programs on this computer (Tandem's scripts) reach outside systems through Workshop instead of holding tokens themselves. They can run the read actions a connector marks `agent: true` ([connector.md](connector.md), Actions), and nothing else.

- **Key.** The agent token, in `~/.workshop/agent-token` (64 hex characters, `0600`, made on first start), sent as `X-Workshop-Agent-Token`. The per-install token and the sign-in cookie are not accepted here, and the agent token is accepted nowhere else.
- **Not for pages.** A request with any `Origin` header answers `403 forbidden`.
- **Reads only.** A write action, a setup action or an action not marked for agents answers `404 not_found`, as if it did not exist. A body with `confirm` answers `400 bad_request`: agents never confirm.
- The connector's `run` gets `{caller: "agent"}` as its third argument, so it can refuse agents (Cloudflare's **Let Tandem read and propose changes**). Every call is logged with the connector and action, never the arguments.

### `GET /api/tools`

`{"tools": [{"connector": "cloudflare", "action": "dns.list", "title": "List DNS records in a zone", "argsSchema": {...}}]}`: the agent actions of every connector that is on and ready.

### `POST /api/tools/<id>/<action>`

Body `{"args": {...}}`, as for `POST /api/connectors/<id>/<action>`. Response `{"result": ...}`. Errors as for connector actions.

## Approvals

A write a connector marks `agent: "ask"`, asked for by an agent through `/api/tools` or `/api/mcp`, becomes a request ([security.md](security.md), Approvals). Asking returns `{"result": {"approval": {"id", "status": "waiting", "title"}}}`, or, when an always-allow rule covers it, `{"result": {"rule": "<id>", "result": ...}}` with the action already run.

- `GET /api/approvals[?status=waiting|approved|failed|rejected]`: `{approvals: [...], waiting}`, newest first, at most 50. A waiting one is worked out from its arguments now: `{id, connector, connectorName, action, actionTitle, title, by ("agent" or "you"), requested, status, lines (the connector's describe hook, in words), scopes, digest, problem?}`. A decided one has `decided`, the `lines` it was approved with, and `error` or `note`.
- `POST /api/approvals/<id>` with `{"approve": true, "digest": "<from the view>", "always": false}` runs the action as the person (confirmed) and answers `{id, status: "approved", result, rule?}`; a digest that does not match what is stored now answers `409 conflict` and runs nothing. `always: true` (own origin only, else `403 local_only`) also adds a rule for the same connector, action and scopes. `{"approve": false, "note": "..."}` rejects. Deciding twice answers `409 conflict`.
- Events: `approvals` with `{waiting}` whenever a request is made or decided.
- `GET /api/tools/approvals/<id>` (agent token): `{id, status, title, result?, error?, note?}`. Never the arguments.

## Activity

`GET /api/activity[?limit=100&connector=<id>&by=you|agent|rule|routine|ai]`: `{entries, lastUsed}`. Each entry is `{at, by, client?, connector, action, kind (read, write, request, reject), ok, error?, ms?, approval?, rule?, summary?}`, newest first (at most 500). `lastUsed` is `{<connector>: <time>}`. Reads made by pages (yours) are not logged; writes always are, and so is every call from an agent, a rule or a routine. `by: "ai"` lines are the manager tools (docs/manager-mcp.md) used by an AI app, named in `client` (Claude, Claude Code, opencode), with connector `workshop`, the tool as the action and a one-line `summary` such as `Read Sam Lee's 1:1 prep`.

## Connected AI

`GET /api/ai[?limit=50]`: `{areas, defaults, apps, recent}`. `areas` are the switches in `<home>/ai-access.json` (tasks, notes, roadmaps, knowledge, people, writes); `apps` is `{claudeDesktop: {installed, connected, file, problem?}, claudeCode: {commands}, opencode: {installed, dir, skills, missing}}`; `recent` is the newest `by: "ai"` activity lines. `PUT /api/ai/access/<area>` with `{"on": true}` changes one switch; `POST /api/ai/connect/claude-desktop` adds Workshop to Claude desktop's config (as `workshop mcp setup` does) and `POST /api/ai/connect/opencode` copies the skills to opencode. Both own origin only, answer the new view (connect adds `message`) and send a `config` event with `changed: ["ai"]`.

## Ship check

`GET /api/ship[?product=<name>]`: `{workspace, products}`, one entry per active product (failing first, then flaky, gaps, ready, no flows): `{name, slug, repos, hasNote, verdict (failing, flaky, gaps, ready, no-flows), counts {total, pass, flaky, fail, untested}, flows, lastRun, prs}`. Each flow is `{id, n, name, steps, pages, status (pass, flaky, fail, untested), at, from, prs}`: its line in the product note's `## Acceptance flows` section (`shared/acceptance-flows.js`) and the newest result for its `[FLOW-n]` test in `<workspace>/.work/*/tests/results-after.json` (eng-agents Core 4.28.0, `Test-Suite.ps1`), from a folder that names one of the product's repos or `- Coverage: <product>`. `prs` are `/pr-review` folders with their review's Checks section (`{id, title, recommendation, tests, ui, flows}`). The workspace is the opencode connector's; without one every flow is untested. `PUT /api/ship/flows/<slug>` with `{"flows": [{id, name, steps, pages}]}` rewrites that section of `notes/products/<slug>.md` (made from the product note template when missing), keeping the rest of the note, and sends a `file` event. Ids are `FLOW-<n>`, unique; the page never reuses one. The same data is the `validation_status` manager tool.

**Release checks and Needs your eyes** (Workshop 1.30.0, Builds 8.3.0). Without `?product=` the answer also has `runs` and `needs`. A release check is kept in `builds/release-checks` (`{id, product, slug, ref, label, startedAt, flows, testsAt, testsSkipped, validateAt, decision {choice, note, at}, cancelled?}`); each one in `runs` (newest 12, not cancelled) adds `steps` (`scope, flows, tests, run, evidence, decide`, each `done`, `now` or `next`), `now`, `running`, `untested`, `results` (per confirmed flow `{id, name, steps, expected, status (pass, flaky, fail, untested, waiting), error, test, cause, check}`), `counts`, `release` (the `Release:` line) and `evidence` (Tandem's `evidence.md`). Its results come from the newest `.work/validate-*` folder with `- Coverage: <product>` written after `validateAt` (eng-agents Core 4.29.0, `/validate`). `needs` is Needs your eyes: `[{key, kind (decide, confirm, fail, gap, flaky, noflows), slug, product, title, detail, run?, flow?, pr?, link?}]`, minus keys marked seen. `POST /api/ship/runs` with `{product, ref?, label?}` starts one; `PUT /api/ship/runs/<id>` with `{flows: [ids]}`, `{tests: "cover"|"skip"}`, `{validate: true}`, `{decision: {choice: ship|back|hand|anyway, note}}` (a note is required for hand and anyway) or `{cancel: true}` changes one; `PUT /api/ship/seen` with `{key}` hides a need until its result changes (the key carries the result it saw). Errors are `bad_request` or `not_found` in words.

## Routines

`GET /api/routines`: `{routines: [{...routine, lastRun, next}], runs, catchUpHours}`. `PUT /api/routines` with `{"routines": [...]}` replaces the list (checked and saved in `config.json`, ids and dates filled in); `POST /api/routines/<id>/run` starts one now and answers the run `{routine, name, at, how, ok, session?, error?}`. Both own origin only. See [config.md](config.md), Routines.

## MCP for agents

`POST /api/mcp` is Workshop as one MCP server, over Streamable HTTP with JSON answers (no event stream, no sessions; `GET` answers 405). Key: the agent token as `X-Workshop-Agent-Token` or `Authorization: Bearer`. Methods: `initialize` (protocol versions 2025-06-18, 2025-03-26, 2024-11-05), `ping`, `tools/list`, `tools/call`; notifications are accepted with 202. Tools:

- `<connector>__<action>`: every connector action agents may use. Reads run (`readOnlyHint: true`); writes marked `agent: "ask"` answer with an approval id.
- `<server>__<tool>`: every tool on the MCP servers you added. Read-only ones run; the rest answer with an approval id.
- `workshop__approval_status` (`{id}`): where a request stands, and its result once approved.
- `workshop__<tool>`: the manager tools ([manager-mcp.md](manager-mcp.md)): `brief`, `tasks_list`, `people_list`, `person`, `one_on_one_notes`, `roadmaps_list`, `roadmap`, `notes_search`, `note_read`, `knowledge`, `validation_status`, and the local writes `task_add`, `task_done`, `note_append`, `receipt_log`. Only the areas switched on in `<home>/ai-access.json` (`workshop mcp access`) are listed; People is off by default. Writes tell open windows as a `PUT` does (`data` and `file` events). The same tools, without the prefix, are served on stdio by `workshop mcp serve`.

A failure is a tool result with `isError: true` and the reason in words.

## Static files

The agent serves one page, Workshop on this computer: the Settings app (`apps/settings/`) and the `shared/` and `icons/` files it loads. `/` redirects to `/apps/settings/`. `/favicon.ico` is the Workshop icon (`icons/favicon-32.png`), for pages with no icon link such as the pair page. It does not serve the hub (`index.html`, `shell/`, `sw.js`, the web app manifest) or any other app: those come from the hosted site ([run-modes.md](run-modes.md)). `GET /api/apps` still lists the app folders the agent knows. It never serves `~/.workshop/`, the data folder, `connectors/`, `agent/`, `tests/` or dot files. Data and files are reachable only through `/api/data` and `/api/files`. Requests that try to leave those folders (`..`, encoded or not) get `404`.

**Work mode** (`features.workMode`, [run-modes.md](run-modes.md), Work mode): the agent serves the pinned copy in `<home>/ui/` instead. `/` and `/index.html` are the hub; every path is looked up in the copy's `build.json`, and only listed files are served (`404` otherwise), after checking their SHA-256 (`500` if a file changed after the build). `/build.json` itself is served so Settings can show the build. Without a usable copy, `/` is a `503` page saying why, and the Settings page above is served as usual.

Static responses use the same Host and Origin checks. Security headers for pages (CSP and others) are defined by WS7 in `docs/security.md`.

## Service worker

The service worker never caches `/api/*` or `/pair`, and never handles the event stream. See [run-modes.md](run-modes.md), Service worker rules.
