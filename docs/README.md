# Workshop contracts

These documents define every interface between the parts of Workshop. Code is written against them, not the other way around. Each contract has a version, examples, and a test.

| Contract | Doc | Version | Schemas | Tested by |
| --- | --- | --- | --- | --- |
| Run modes and backends | [run-modes.md](run-modes.md) | 1 | none | `tests/contract/security.test.mjs` |
| App switches | [apps.md](apps.md) | 1 | `app-switches` | `agent/test/app-switches.test.mjs` |
| Rail order | [apps.md](apps.md), Rail order | `settings.rail` v1 | none | `shared/test/rail-order.test.mjs` |
| Config file | [config.md](config.md) | `configVersion: 1` | `config`, `config-public`, `config-patch`, `config-put-response` | `tests/contract/config.test.mjs` |
| Agent HTTP API | [agent-api.md](agent-api.md) | `api: 1` | `health`, `session`, `error`, `apps-response`, `data-*`, `file-*`, `connector-*`, `event` | `tests/contract/*.test.mjs` |
| Connector module | [connector.md](connector.md) | `api: 1` | `config-form` | `tests/contract/connectors.test.mjs`, `tests/check-contracts.mjs` |
| App manifest | [app-manifest.md](app-manifest.md) | `manifestVersion: 1` | `app` | `tests/contract/apps.test.mjs`, `tests/check-contracts.mjs` |
| SDK | [sdk.md](sdk.md) | `sdk: 1` | `sdk-message` | `tests/check-contracts.mjs` (examples) |
| Data folder and data files | [data-format.md](data-format.md) | envelope `api: 1`, items per collection | `data-envelope`, `data-bundle`, `data-moved` | `tests/contract/data.test.mjs`, `tests/contract/folder.test.mjs`, `tests/contract/merge.test.mjs` |
| `.work` files | [work-format.md](work-format.md) | `work: 1` | none (regexes) | `tests/contract/work-format.test.mjs` |
| Tandem health | [tandem-health.md](tandem-health.md) | `version: 1` | none (`examples/work/expected-health.json`) | `connectors/opencode/test/tandem-health.test.mjs`, eng-agents `Test-HealthFormat.ps1` |
| Bench (Tandem eval results) | [bench.md](bench.md) | results `version: 1` to `3` | none | `connectors/opencode/test/evals.test.mjs`, `apps/bench/test/*.test.mjs`, eng-agents `Test-Harness.ps1` |
| Handoffs between apps | [handoffs.md](handoffs.md) | `handoffs` collections v1 | `handoff-item` | `tests/check-contracts.mjs` (examples) |
| People directory | [people.md](people.md) | `settings.people` v2 | `person`, `person-group` | `tests/check-contracts.mjs` (examples) |
| Summaries for other apps | [summaries.md](summaries.md) | `summary` collections v1 | `summary-card` | `tests/check-contracts.mjs` (examples) |
| Teams | [teams.md](teams.md) | `settings.teams` v1 | `team` | `tests/check-contracts.mjs` (examples) |
| Products | [products.md](products.md) | `settings.products` v1 | `product` | `tests/check-contracts.mjs` (examples), `shared/test/products.test.mjs` |
| Focus hours and lunch | [focus.md](focus.md) | `settings.focus` v1 | `focus-settings`, `focus-day` | `tests/check-contracts.mjs` (examples), `shared/test/focus.test.mjs` |
| The software factory | [factory.md](factory.md) | opencode connector `factory`, `.work/factory.json` v1 | | `connectors/opencode/test/factory.test.mjs`, `connectors/opencode/test/connector.test.mjs` |
| Writing voice | [writing.md](writing.md) | `settings.writing` v1 | none | `apps/settings/test/voice-model.test.mjs`, `connectors/opencode/test/voice.test.mjs` |
| App settings | [app-settings.md](app-settings.md) | `settings.app-settings` v1 | `app-setting` | `tests/check-contracts.mjs` (examples), `shared/test/app-settings.test.mjs` |
| Boundaries and shared files | [shared.md](shared.md) | 1 | none | `tests/check-boundaries.mjs`, `tests/check-extract.mjs`, `tests/switches-e2e.py`, `shared/test/sdk-contract-reads.test.mjs` |
| Site config | [site.md](site.md) | `site: 1` | none | `tests/check-site.mjs` |
| Hub request and answer | [hub.md](hub.md) | `route.json` v1 | `hub-route` | `tests/check-contracts.mjs` (examples) |
| Conversations (hub threads, Chat tab) | [chat.md](chat.md) | `chats.json` v1 (connector only) | none | `connectors/opencode/test/chat.test.mjs` |

Also here, not contracts: [manager-mcp.md](manager-mcp.md) (Workshop for Claude: the MCP server, plugin and skills), [opencode.md](opencode.md) (opencode on your repos: install, models, where context goes), [local-models.md](local-models.md) (running Tandem on a model you host), [team-testing.md](team-testing.md) (prerequisites before testing with work data), [security.md](security.md) and [for-security-teams.md](for-security-teams.md).

## Layout

- `docs/*.md`: the contracts.
- `docs/schemas/<name>.schema.json`: JSON Schemas (draft 2020-12 subset, see below).
- `docs/examples/<name>.<case>.json`: valid examples. Each one must validate against `schemas/<name>.schema.json`.
- `docs/examples/invalid/<name>.<case>.json`: examples that must fail validation. They prove the schema constrains what the doc says it does.
- `docs/examples/work/`: a synthetic `.work` folder for [work-format.md](work-format.md) and [tandem-health.md](tandem-health.md).
- `tests/mock-agent.mjs`: a small agent that implements [agent-api.md](agent-api.md), keeping data in a data folder (a temporary one unless given `dataDir`).
- `tests/contract/`: the contract suite. It runs against the mock and against the real agent in CI.

## Schema subset

Schemas use these JSON Schema keywords only, so the validator in `tests/lib/schema.mjs` (no dependencies) can check them and WS1 can copy it: `$ref`, `$defs`, `type`, `properties`, `required`, `additionalProperties`, `patternProperties`, `propertyNames`, `items`, `enum`, `const`, `pattern`, `format` (`date-time`, `uri`), `minimum`, `maximum`, `minLength`, `maxLength`, `minItems`, `maxItems`, `uniqueItems`, `oneOf`, `anyOf`, `allOf`, `not`, `title`, `description`, `default`, `examples`, and keys starting with `x-workshop-`. Any other keyword makes the check fail.

Response schemas set `additionalProperties: false`, so an implementation cannot add a field without a docs change. Clients must still ignore fields they do not know, so a later minor change does not break them.

## Changing a contract

1. Open a separate PR that changes only `docs/` (and the mock and contract tests to match). Say why.
2. A change that breaks existing clients bumps that contract's version.
3. Workstream PRs never change `docs/`. A red contract test blocks merge.

## Run the checks

```
node tests/check-contracts.mjs
node --test "tests/contract/*.test.mjs"
```

To run the suite against another implementation, see [tests/contract/README.md](../tests/contract/README.md).
