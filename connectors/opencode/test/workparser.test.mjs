// lib/workparser.mjs, the .work parser in JavaScript: it must read every folder the way parser/New-Dashboard.ps1
// does. The parity tests run both on the same workspaces and compare the models (skipped without PowerShell);
// the rest check the JavaScript on its own, so they run everywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { readWork, isoLocal, remoteWeb, branchLinks, field, section, hiddenSet } from "../lib/workparser.mjs";
import { hasGit, hasPowerShell, makeWorkspace, REPO } from "./harness.mjs";

const ps = ["pwsh", "powershell"].find((exe) => spawnSync(exe, ["-NoProfile", "-Command", "1"], { windowsHide: true }).status === 0);
const script = path.join(REPO, "connectors", "opencode", "parser", "New-Dashboard.ps1");
const noPs = hasPowerShell ? false : "PowerShell is not installed (the parity tests run New-Dashboard.ps1)";
const noGit = hasGit ? false : "git is not installed";

function fromPs(work, config, hide = []) {
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-WorkRoot", work, "-AsJson", "-ConfigPath", config];
  if (hide.length) args.push("-Hide", hide.join(","));
  const r = spawnSync(ps, args, { cwd: path.dirname(work), encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
// Everything but the clock and the command that re-runs the PowerShell page.
// Sort-Object is not stable, so items (and activity) with the same time come out in either order: compare ties by folder.
const comparable = (m) => {
  const c = structuredClone(m);
  delete c.generated; delete c.generatedMs; delete c.refreshShell;
  c.items.sort((a, b) => b.modifiedMs - a.modifiedMs || a.folder.localeCompare(b.folder));
  c.activity.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || b.modifiedMs - a.modifiedMs || b.order - a.order || a.folder.localeCompare(b.folder));
  return c;
};

const g = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
function gitRepo(dir, { branch = "main", remote = null, commits = 1 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  g(dir, "init", "-q", "-b", "main");
  g(dir, "config", "user.email", "t@example.com"); g(dir, "config", "user.name", "T"); g(dir, "config", "commit.gpgsign", "false");
  for (let i = 0; i < commits; i++) { fs.writeFileSync(path.join(dir, `f${i}.txt`), `${i}\n`); g(dir, "add", "."); g(dir, "commit", "-q", "-m", `commit ${i}`); }
  if (remote) g(dir, "remote", "add", "origin", remote);
  if (branch !== "main") g(dir, "checkout", "-q", "-b", branch);
}

// ASCII commit messages: Windows PowerShell reads git's UTF-8 output in the console code page, so New-Dashboard.ps1
// garbles "caf\u00e9" there; the JavaScript reads it right (checked on its own below).
// The edge cases New-Dashboard.ps1 handles: CRLF files, placeholders, odd case, local ids, PR reviews, scopes,
// paused and blocked items, a changed file list, categories, and repos with remotes of every kind.
function richWorkspace() {
  const ws = makeWorkspace({ repos: hasGit });
  const w = (rel, text, crlf = false) => { const p = path.join(ws.work, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, crlf ? text.replace(/\n/g, "\r\n") : text); };
  w("L7-local-thing/workitem.md", "# Work item L7: Local thing ✓\n\n- Type: Bug\n- Link: https://example.test/notes/7\n");
  w("L7-local-thing/progress.md", "# Progress: L7 Local thing\n\n## 2026-11-01 09:00 | /do-task | build\n- Did: Tried it\n- Verify: FAIL tests\n- Notes: Blocked on the API\n");
  w("L7-local-thing/repos.md", "Lane: bug\n\n| Order | Folder | Branch | Shared | Why |\n|---|---|---|---|---|\n| 1 | `Platform/api` | dev/bug/L7-local-thing | y | API |\n");
  w("L7-local-thing/tasks.md", "## [ ] Task 1: Fix it\n- Repo: Platform/api\n## [x] Task 2: Test it\n");
  w("50001-crlf-item/workitem.md", "# Work item 50001: CRLF item\n\n- Type: User Story\n- State: New\n- ADO: work (Main/Web Shop)\n- Fetched: 2026-11-02\n", true);
  w("50001-crlf-item/repos.md", "- Lane: Feature\n\n| Order | Folder | Branch | Shared | Why |\n| --- | --- | --- | --- | --- |\n| 1 | `gh-repo` | `dev/feature/50001-crlf` | no | <why> |\n| 2 | ado repo | dev/feature/50001-crlf | | |\n", true);
  w("50001-crlf-item/spec.md", "# Spec\n\nStatus: APPROVED\n", true);
  w("50001-crlf-item/plan.md", "Status: DRAFT\n", true);
  w("50001-crlf-item/paused.md", "# Paused\n\nStatus: paused\n- Paused: 2026-11-03\n- Reason: Not given\n- In progress: Task 2\n\n## Work in progress\n\nNone.\n\n## Waiting on\n\n- Nothing\n", true);
  w("50001-crlf-item/pr.md", "# PR text\n\n## gh-repo\n\n- **Branch:** `dev/feature/50001-crlf` → `develop`\n**Title:** Add the thing\n\n**Description:**\n\n---\nBody line one\n<!-- note -->\n\n## missing-repo\nBranch: a -> b\nTitle: <title>\nDescription: <desc>\n", true);
  w("50002-reviewed/workitem.md", "# Work item 50002: Reviewed\n\n- Type: Bug\n");
  w("50002-reviewed/repos.md", "Lane: bug\n| 1 | gh-repo | dev/bug/50002 | | |\n");
  w("50002-reviewed/bug.md", "Status: APPROVED\n");
  w("50002-reviewed/tasks.md", "## [x] Task 1: Done thing\n");
  w("50002-reviewed/review.md", "Verdict: changes requested\n");
  // One feature gate (eng-agents Core 4.0.0): /spec drafted spec, plan and tasks; /approve covers spec and plan.
  w("50003-one-gate/workitem.md", "# Work item 50003: One gate\n\n- Type: User Story\n");
  w("50003-one-gate/repos.md", "Lane: feature\n| 1 | gh-repo | dev/feature/50003-one-gate | | |\n");
  w("50003-one-gate/spec.md", "# Spec\n\nStatus: DRAFT\n");
  w("50003-one-gate/plan.md", "# Plan\n\nStatus: DRAFT\n");
  w("50003-one-gate/tasks.md", "## [ ] Task 1: Do it\n- Repo: gh-repo\n");
  w("PR-77/context.md", "# Pull request 77: Tidy logging\n\n- Repo: gh-repo (folder `gh-repo`)\n- Author: Dev Two\n- Branch: feature/logs\n- Source commit: abcdef123\n- Size: 3 files\n");
  w("PR-77/review.md", "Reviewed commit: abcdef1\nReviewed: 2026-11-04\nRecommendation: Approve\nRisk: low\n\n## Summary\n\nFine.\n\n## Comments\n\n### c2\n- File: `a.js`\n- Severity: Should fix\n> Rename this.\n> Please.\n\n### C3\n- Severity: weird\n\n## Questions for the author\n\n- Why now?\n- None\n* <q>\n");
  w("PR-77/history/review-1.md", "old\n");
  w("scope-payments/epics.md", "Epic: Payments v2\n");
  w("scope-payments/stories.md", "Status: APPROVED\n");
  w("scope-payments/milestones.md", "Status: APPROVED\n");
  w("scope-payments/backlog.csv", "a,b\n");
  w("docs-onboarding/sources.md", "x\n");
  w("docs-onboarding/check.md", "x\n");
  // Flow cards v1: a closed spike, a doc saved to the repo (/publish), a doc saved to Notes (saved.md), CRLF in each.
  w("spike-sessions/findings.md", "# Spike findings: Longer sessions\n");
  w("spike-sessions/closed.md", "Closed: started L12 as a feature on 2026-11-16.\r\nmore\r\n");
  // An error log diagnosis (Core 4.3.0): log.md and a Fix type header.
  w("spike-log-timeout/log.md", "System.TimeoutException: The operation timed out\n");
  w("spike-log-timeout/findings.md", "# Spike findings: Eligibility timeout\r\n\r\nKind: Error log\r\nFix type: Configuration\r\n\r\n## Short answer\r\n\r\nRaise the timeout.\r\n");
  w("docs-gateway/sources.md", "Doc: docs/run.md\r\n\r\nStatus: SAVED to docs/run.md on 2026-11-16\r\n");
  w("docs-gateway/check.md", "x\n");
  w("docs-folio/sources.md", "Doc: docs/a.md\n");
  w("docs-folio/saved.md", "Saved to Notes from docs/a.md on 2026-11-16.\n");
  w("random-folder/notes.md", "x\n");
  w("_private/ignored.md", "x\n");
  w("41207-fix-login-timeout/zz-extra.md", "x\n");
  w("41207-fix-login-timeout/Another.md", "x\n");
  fs.mkdirSync(path.join(ws.dir, "Platform"), { recursive: true });
  fs.mkdirSync(path.join(ws.dir, "Empty Category"), { recursive: true });
  if (hasGit) {
    const origin = path.join(path.dirname(ws.dir), "origin-gh.git");
    g(path.dirname(ws.dir), "init", "-q", "--bare", origin);
    gitRepo(path.join(ws.dir, "gh-repo"), { branch: "dev/feature/50001-crlf", remote: "git@github.com:acme/gh-repo.git", commits: 2 });
    gitRepo(path.join(ws.dir, "ado repo"), { branch: "dev/feature/50001-crlf", remote: "https://user@dev.azure.com/acme/Web%20Shop/_git/ado-repo" });
    gitRepo(path.join(ws.dir, "Platform", "api"), { branch: "dev/bug/L7-local-thing", remote: "ssh://git@ssh.example.org:2222/team/api.git" });
    gitRepo(path.join(ws.dir, "Platform", "web"), { remote: origin });
    g(path.join(ws.dir, "Platform", "web"), "push", "-q", "-u", "origin", "main");
    fs.writeFileSync(path.join(ws.dir, "Platform", "web", "dirty caf\u00e9.txt"), "x\n"); // git quotes this name
    fs.writeFileSync(path.join(ws.dir, "Platform", "web", "f0.txt"), "changed\n");
    g(path.join(ws.dir, "Platform", "web"), "commit", "-q", "-am", "ahead by one");
    gitRepo(path.join(ws.dir, "Platform", "empty"), { commits: 0 });
    gitRepo(path.join(ws.dir, "Platform", "Lighthouse Edge", "ui"), {}); // a nested category, with a space
  }
  const config = path.join(path.dirname(ws.dir), "eng-config.json");
  fs.writeFileSync(config, JSON.stringify({ default: "work", connections: { work: { serverUrl: "https://ado.example.test/tfs/", collection: "Main", project: "Web Shop" } } }));
  return { ...ws, config };
}

test("parity: the example workspace reads the same as New-Dashboard.ps1", { skip: noPs }, async () => {
  const ws = makeWorkspace({ repos: hasGit });
  try {
    const config = path.join(ws.dir, "no-config.json");
    const js = await readWork({ workRoot: ws.work, configPath: config });
    assert.deepEqual(comparable(js), comparable(fromPs(ws.work, config)));
  } finally { ws.remove(); }
});

test("parity: edge cases (CRLF, odd case, local ids, PR reviews, scopes, paused, blocked, remotes, categories)", { skip: noPs || noGit }, async () => {
  const ws = richWorkspace();
  try {
    const js = await readWork({ workRoot: ws.work, configPath: ws.config });
    const pw = fromPs(ws.work, ws.config);
    for (const it of pw.items) assert.deepEqual(js.items.find((x) => x.folder === it.folder), it, `item ${it.folder}`);
    assert.deepEqual(comparable(js), comparable(pw));
  } finally { ws.remove(); }
});

test("parity: no git on PATH reads items and repos without git state", { skip: noPs }, async () => {
  const ws = makeWorkspace({ repos: hasGit });
  try {
    const config = path.join(ws.dir, "none.json");
    const js = await readWork({ workRoot: ws.work, configPath: config, gitOk: false });
    assert.equal(js.gitAvailable, false);
    for (const r of js.repos) { assert.equal(r.git.isGit, true); assert.equal(r.git.branch, null); }
  } finally { ws.remove(); }
});

test("the example workspace gives the items docs/examples/work/expected.json describes", async () => {
  const ws = makeWorkspace();
  try {
    const js = await readWork({ workRoot: ws.work, configPath: path.join(ws.dir, "none.json") });
    const expected = JSON.parse(fs.readFileSync(path.join(REPO, "docs", "examples", "work", "expected.json"), "utf8")).items;
    for (const e of expected) {
      const it = js.items.find((x) => x.folder === e.folder);
      assert.ok(it, e.folder);
      for (const k of ["kind", "id", "title", "type", "adoState", "lane", "laneGuessed", "gates", "bucket", "stage"]) if (k in e) assert.deepEqual(it[k], e[k], `${e.folder}.${k}`);
    }
  } finally { ws.remove(); }
});

test("edge cases on their own: local ids, blocked, paused, PR review, scope, CRLF", { skip: noGit }, async () => {
  const ws = richWorkspace();
  try {
    const m = await readWork({ workRoot: ws.work, configPath: ws.config });
    const by = (f) => m.items.find((i) => i.folder === f);
    assert.equal(by("L7-local-thing").url, "https://example.test/notes/7");
    assert.equal(by("L7-local-thing").blocked, "Blocked on the API");
    assert.equal(by("L7-local-thing").next.command, "/bug L7");
    assert.equal(by("50001-crlf-item").bucket, "paused");
    assert.equal(by("50001-crlf-item").paused.reason, null);
    assert.equal(by("50001-crlf-item").url, "https://ado.example.test/tfs/Main/Web%20Shop/_workitems/edit/50001");
    assert.equal(by("50001-crlf-item").pr[0].target, "develop");
    assert.equal(by("50001-crlf-item").pr[0].links.pr, "https://github.com/acme/gh-repo/compare/develop...dev/feature/50001-crlf?expand=1");
    assert.equal(by("50002-reviewed").stage, "review");
    assert.equal(by("50003-one-gate").next.stage, "plan", "one gate: spec and plan drafts wait together at the plan stage");
    assert.equal(by("50003-one-gate").next.command, "/approve 50003");
    assert.equal(by("50003-one-gate").next.action, "Review spec.md, plan.md and tasks.md");
    assert.equal(by("50003-one-gate").bucket, "needs");
    assert.equal(by("PR-77").state, "Approve, 2 comments");
    assert.deepEqual(by("PR-77").prReview.counts, { blocking: 0, "should-fix": 1, optional: 1 });
    assert.deepEqual(by("PR-77").prReview.questions, ["Why now?"]);
    assert.equal(by("PR-77").prReview.history, 1);
    assert.equal(by("scope-payments").state, "Import file ready");
    assert.equal(by("_private"), undefined);
    // Flow cards v1: a spike closed at its findings fork, and a doc saved to the repo or to Notes.
    assert.equal(by("spike-log-timeout").fixType, "Configuration");
    assert.equal(by("spike-log-timeout").fromLog, true);
    assert.equal(by("spike-log-timeout").summary, "Raise the timeout.");
    assert.equal(by("spike-sessions").fixType, undefined, "a spike without a Fix type line has none");
    assert.equal(by("spike-sessions").state, "Closed");
    assert.equal(by("spike-sessions").nextText, "started L12 as a feature on 2026-11-16.");
    assert.equal(by("docs-gateway").state, "Saved");
    assert.equal(by("docs-gateway").nextText, "Saved to docs/run.md on 2026-11-16");
    assert.equal(by("docs-folio").state, "Saved");
    assert.equal(by("docs-folio").nextText, "Saved to Notes from docs/a.md on 2026-11-16.");
    assert.equal(by("docs-onboarding").state, "Fact-checked");
    assert.deepEqual(m.repoCategories, ["Empty Category", "Platform", "Platform/Lighthouse Edge"]);
    assert.ok(m.repos.some((r) => r.folder === "Platform/Lighthouse Edge/ui"), "repos in nested categories are listed");
    assert.ok(m.repos.some((r) => r.folder === "Platform/api" && r.owner === "L7" && r.ownerKnown));
    // Non-ASCII commit messages come through as written (New-Dashboard.ps1 garbles them on Windows).
    const gh = path.join(ws.dir, "gh-repo");
    fs.writeFileSync(path.join(gh, "accent.txt"), "x\n"); g(gh, "add", "."); g(gh, "commit", "-q", "-m", "caf\u00e9 \u2713");
    const again = await readWork({ workRoot: ws.work, configPath: ws.config });
    assert.equal(again.repos.find((r) => r.folder === "gh-repo").git.lastMsg, "caf\u00e9 \u2713");
  } finally { ws.remove(); }
});

test("helpers match .NET: remotes, links, fields, sections, ISO dates", () => {
  assert.deepEqual(remoteWeb("git@ssh.dev.azure.com:v3/org/Proj/repo"), { url: "https://dev.azure.com/org/Proj/_git/repo", kind: "ado" });
  assert.deepEqual(remoteWeb("https://me:tok@github.com/a/b.git/"), { url: "https://github.com/a/b", kind: "github" });
  assert.deepEqual(remoteWeb("ssh://git@host:22/x/y.git"), { url: "https://host/x/y", kind: "other" });
  assert.equal(remoteWeb("not a remote"), null);
  assert.deepEqual(branchLinks({ url: "https://h/c/p/_git/r", kind: "ado" }, "dev/x(1)", "main"), { branch: "https://h/c/p/_git/r?version=GBdev%2Fx%281%29", pr: "https://h/c/p/_git/r/pullrequestcreate?sourceRef=dev%2Fx%281%29&targetRef=main" });
  assert.equal(field("x\n- Type: `<type>`\n", "Type"), null);
  assert.equal(field("TYPE:  Bug  \r\n", "type"), "Bug");
  assert.equal(section("## Summary\r\n\r\nHi <!-- x -->\r\n## Next\n", "Summary"), "Hi");
  assert.match(isoLocal(1762613010123456700n), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.1234567[+-]\d{2}:\d{2}$/);
});

// Hidden folders (opencode hiddenRepos): a category hides itself and everything under it, "Category/repo" one repo,
// "repo" a top-level repo. Up to 4 names; anything else is ignored.
const HIDE = ["platform", "Empty Category/", "gh-repo", "Platform\\web", "bad/../x", "a/b/c/d/e", ""];

test("parity: hidden folders read the same as New-Dashboard.ps1 -Hide", { skip: noPs || noGit }, async () => {
  const ws = richWorkspace();
  try {
    for (const hide of [HIDE, ["Platform/web", "ado repo"], ["platform/lighthouse edge"]]) {
      const js = await readWork({ workRoot: ws.work, configPath: ws.config, hide });
      assert.deepEqual(comparable(js), comparable(fromPs(ws.work, ws.config, hide.filter((h) => !h.includes(",")))));
    }
  } finally { ws.remove(); }
});

test("hidden folders leave out a category with its repos, or one repo", { skip: noGit }, async () => {
  const ws = richWorkspace();
  try {
    const all = await readWork({ workRoot: ws.work, configPath: ws.config });
    const folders = (m) => m.repos.map((r) => r.folder);
    assert.ok(folders(all).includes("Platform/api") && folders(all).includes("gh-repo"));
    // The whole category, case ignored: no repo in it, and it is not offered as a category.
    const cat = await readWork({ workRoot: ws.work, configPath: ws.config, hide: ["platform"] });
    assert.deepEqual(folders(cat).filter((f) => f.startsWith("Platform/")), []);
    assert.deepEqual(cat.repoCategories, ["Empty Category"]);
    assert.ok(folders(cat).includes("gh-repo"));
    // One repo in a category (backslash form), and one at the top.
    const one = await readWork({ workRoot: ws.work, configPath: ws.config, hide: ["Platform\\web", "gh-repo/"] });
    assert.ok(!folders(one).includes("Platform/web") && folders(one).includes("Platform/api"));
    assert.ok(!folders(one).includes("gh-repo"));
    assert.deepEqual(one.repoCategories, ["Empty Category", "Platform", "Platform/Lighthouse Edge"]);
    // A nested category, with everything under it.
    const nested = await readWork({ workRoot: ws.work, configPath: ws.config, hide: ["platform/lighthouse edge"] });
    assert.ok(!folders(nested).includes("Platform/Lighthouse Edge/ui") && folders(nested).includes("Platform/api"));
    assert.deepEqual(nested.repoCategories, ["Empty Category", "Platform"]);
    // Items that name a hidden repo still read (their repo state comes from repos.md, not the list).
    assert.ok(cat.items.some((i) => i.id === "L7"));
  } finally { ws.remove(); }
});

test("hiddenSet keeps one to four names and drops the rest", () => {
  assert.deepEqual([...hiddenSet(HIDE)], ["platform", "empty category", "gh-repo", "platform/web"]);
  assert.deepEqual([...hiddenSet(["a/b/c/d"])], ["a/b/c/d"]);
  assert.deepEqual([...hiddenSet(null)], []);
  assert.deepEqual([...hiddenSet(["..", "/", " Tools "])], ["tools"]);
});

test("a missing work folder is an error that says what to pass", async () => {
  await assert.rejects(readWork({ workRoot: path.join(REPO, "no-such-folder", ".work") }), /No work folder at/);
});

test("repos.md Path (eng-agents Core 4.8.0): a worktree under .worktrees, anything else ignored", async () => {
  const { repoRows } = await import("../lib/workparser.mjs");
  const rows = repoRows([
    "| Order | Repo folder | Branch | Shared? | Why it is involved | Base | Path |",
    "|---|---|---|---|---|---|---|",
    "| 1 | api | dev/feature/1-x | no | the API | origin/main | .worktrees/1-x/api |",
    "| 2 | web | dev/feature/1-x | no | the UI | origin/main | |",
    "| 3 | evil | dev/feature/1-x | no | no | origin/main | ../outside |",
    "| 4 | old | dev/feature/1-x | no | six columns | origin/main |",
  ].join("\n"));
  assert.deepEqual(rows.map((r) => r.path), [".worktrees/1-x/api", null, null, null]);
});

test("observations.md lines parse; other lines are skipped", async () => {
  const { parseObservations, startArgs } = await import("../lib/observations.mjs");
  const list = parseObservations("# Observations\n\n- O3 | 2026-11-18 | debt | api | L2 | Two retry helpers do the same thing\n- O4 | 2026-11-18 | weird | - | - | Unknown kind reads as idea\n- nope\n");
  assert.deepEqual(list.map((o) => [o.id, o.kind, o.repo, o.source]), [["O3", "debt", "api", "L2"], ["O4", "idea", null, null]]);
  const a = startArgs(list[0]);
  assert.equal(a.lane, "quick");
  assert.equal(a.title, "Two retry helpers do the same thing");
  assert.match(a.description, /Noticed by Tandem \(O3, 2026-11-18, while working on L2\)\.\nRepo: api/);
});

test("Core 4.10.0 and 4.12.0: story, trial, step and onboarding are read only when present", async () => {
  const { storyOf, stepOf, onboardingOf } = await import("../lib/workparser.mjs");
  assert.equal(storyOf("# Work item L1: x\n\n- Type: Feature\n"), null);
  assert.deepEqual(storyOf("- Epic: scope-ws\r\n- Story: 1.2\r\n- Depends on: L1, L2\r\n- Repos: `api`, web\r\n- Areas: api/src\r\n- Breakdown: approved 2026-11-19\r\n"),
    { epic: "scope-ws", story: "1.2", dependsOn: ["L1", "L2"], repos: ["api", "web"], areas: ["api/src"], breakdown: true });
  assert.deepEqual(storyOf("- Epic: scope-ws\n- Depends on: none\n").dependsOn, []);
  assert.equal(storyOf("- Epic: scope-ws\n").breakdown, false);
  assert.deepEqual(stepOf("- Step: test | 2026-11-19T16:00:00Z\r\n"), { name: "test", at: "2026-11-19T16:00:00Z" });
  assert.equal(stepOf("- Step: deploy | 2026-11-19T16:00:00Z\n"), null);
  assert.equal(stepOf(""), null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "onb-"));
  try {
    fs.mkdirSync(path.join(dir, "_onboarding"));
    fs.writeFileSync(path.join(dir, "_onboarding", "sample-portal.md"), "# Onboarding: Sample Portal\n\n- Product: Sample Portal\n- Scan: done 2026-11-19 | api, web\n- Trial: L3\n");
    fs.writeFileSync(path.join(dir, "_onboarding", "Bad Name.md"), "- Product: x\n");
    assert.deepEqual(onboardingOf(dir), [{ product: "Sample Portal", file: "sample-portal.md", scan: { date: "2026-11-19", repos: ["api", "web"] }, trial: "L3", live: null }]);
    assert.deepEqual(onboardingOf(path.join(dir, "missing")), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("tests/results-*.json (eng-agents Core 4.14.0): the newest run after the change becomes the item's tests", async () => {
  const { testsOf } = await import("../lib/workparser.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tests-of-"));
  try {
    assert.equal(testsOf(dir), null, "no tests folder");
    fs.mkdirSync(path.join(dir, "tests"));
    const w = (name, r) => fs.writeFileSync(path.join(dir, "tests", `results-${name}.json`), "\uFEFF" + JSON.stringify({ version: 1, name, ...r }));
    w("before", { verdict: "fail", failed: 3, at: "2026-11-19T18:00:00Z" });
    assert.equal(testsOf(dir), null, "the before run is only the baseline");
    w("after", { verdict: "fail", passed: 40, failed: 1, flaky: 0, newTests: [{}, {}], acceptance: ["AC-1", "x"], at: "2026-11-19T17:00:00Z" });
    assert.deepEqual(testsOf(dir), { verdict: "fail", passed: 40, failed: 1, flaky: 0, newTests: 2, acceptance: ["AC-1"], at: "2026-11-19T17:00:00Z" });
    w("pr", { verdict: "pass", passed: 41, failed: 0, flaky: 1, at: "2026-11-19T17:30:00Z" });
    assert.equal(testsOf(dir).verdict, "pass", "the newest run wins");
    fs.writeFileSync(path.join(dir, "tests", "results-broken.json"), "{");
    assert.equal(testsOf(dir).verdict, "pass", "an unreadable file is skipped");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("recheck.md (eng-agents Core 4.31.0 /recheck): the newest check before publishing", async () => {
  const { recheckOf } = await import("../lib/workparser.mjs");
  assert.equal(recheckOf(null), null);
  assert.equal(recheckOf("# Check again: L4\n\n- At: 2026-12-08 09:30\n"), null, "no Result line");
  const r = recheckOf([
    "# Check again: L4", "", "- At: 2026-12-08 09:30", "- Result: FAIL", "- Base moved: yes", "",
    "## web", "", "- Catch up: rebase=clean", "- Build: pass", "- Unit tests: pass 212", "- Regression tests: Tests: FAIL 40 passed, 1 failed",
    "- Failing:", "  - [FLOW-3] Pay a claim", "  - [FLOW-4] Refund", "",
    "## api", "", "- Catch up: rebase=none", "- Build: pass", "- Unit tests: pass", "- Regression tests: none in this repo", "- Failing: none", "",
  ].join("\r\n"), 5);
  assert.equal(r.result, "FAIL");
  assert.equal(r.baseMoved, true);
  assert.equal(r.atMs, new Date(2026, 11, 8, 9, 30).getTime());
  assert.deepEqual(r.repos.map((x) => [x.repo, x.catchUp, x.failing]), [["web", "clean", ["[FLOW-3] Pay a claim", "[FLOW-4] Refund"]], ["api", "none", []]]);
  assert.equal(r.repos[0].unit, "pass 212");
  assert.equal(recheckOf("- Result: pass\n- At: soon", 7).atMs, 7, "no readable time falls back to the file's");
});
