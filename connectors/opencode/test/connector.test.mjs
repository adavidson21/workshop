// The opencode connector against fake opencode 1.x and 2.x servers, through a ctx like the agent's.
// Each test names the PARITY.md item it covers, for example [P-run].
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { after, before, describe, test } from "node:test";
import oc from "../index.mjs";
import { startFakeOpencode } from "./fake-opencode.mjs";
import { autoTiming, autoWatch } from "../lib/autopilot.mjs";
import { sessions } from "../lib/opencode-state.mjs";
import { linuxTerminal } from "../lib/console-window.mjs";
import { EXAMPLE_WORK, configFor, fakeCtx, hasGit, hasPowerShell, makeFakeCli, makeWorkspace, waitFor } from "./harness.mjs";

const skip = false; // the connector reads .work itself since 1.6.0; PowerShell is not needed
const PASSWORD = "fake-service-password-5d1e";
const expected = JSON.parse(fs.readFileSync(path.join(EXAMPLE_WORK, "expected.json"), "utf8"));
const numbered = expected.items.filter((i) => i.kind === "item");

const call = (name, args = {}, ctx) => oc.actions[name].run(args, ctx);
async function rejects(promise, code, re) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.code, code, `expected code ${code}, got ${e.code}: ${e.message}`);
    if (re) assert.match(e.message, re);
    return true;
  });
}

async function startConnector(config, env = {}) {
  const f = fakeCtx(config, env);
  await oc.start(f.ctx);
  await waitFor(() => oc.status().state !== "starting", "the connector to read .work", 60000);
  return f;
}

const busyEvent = (kind, sid) => (kind === "v1" ? { type: "session.status", properties: { sessionID: sid, status: { type: "busy" } } } : { type: "session.execution.started", data: { sessionID: sid } });
const idleEvent = (kind, sid) => (kind === "v1" ? { type: "session.idle", properties: { sessionID: sid } } : { type: "session.execution.succeeded", data: { sessionID: sid } });
// A step that fails on a model error: 1.x sends session.error then idle; 2.x one failed event.
const failEvents = (kind, sid, message) => (kind === "v1"
  ? [{ type: "session.error", properties: { sessionID: sid, error: { name: "APIError", data: { message } } } }, { type: "session.idle", properties: { sessionID: sid } }]
  : [{ type: "session.execution.failed", data: { sessionID: sid, error: { message } } }]);

for (const kind of ["v1", "v2"]) {
  describe(`opencode ${kind === "v1" ? "1.x" : "2.x"} (explicit URL)`, { skip }, () => {
    let ws, fake, f;
    const ctx = () => f.ctx;
    const live = async () => (await call("state", {}, ctx())).liveMode.live;
    // Busy first, and seen, then idle: sent together, the session can read idle before the busy event
    // is handled, and a late busy then makes the next test's action fail with "still working".
    const finish = async (sid) => {
      fake.send(busyEvent(kind, sid));
      await waitFor(async () => (await live()).sessions[sid]?.status === "busy", "the session to be busy");
      fake.send(idleEvent(kind, sid));
      await waitFor(async () => (await live()).sessions[sid]?.status === "idle", "the session to go idle");
    };

    before(async () => {
      ws = makeWorkspace();
      fake = await startFakeOpencode({ kind, password: kind === "v2" ? PASSWORD : null });
      f = await startConnector(configFor(ws.dir, { url: fake.url }), { OPENCODE_SERVER_PASSWORD: PASSWORD });
      await waitFor(() => oc.status().details.opencode.connected && fake.state.streams.size === 1, "opencode to connect");
    });
    after(async () => {
      await oc.stop();
      await fake.close();
      ws.remove();
    });

    test("[P-connect] connects and follows the event stream", async () => {
      const s = oc.status();
      assert.equal(s.state, "ready");
      assert.equal(s.message, null);
      assert.equal(s.details.opencode.kind, kind);
      assert.equal(s.details.opencode.version, fake.state.version);
      assert.equal(s.details.workspace, ws.dir);
      assert.equal(fake.state.streams.size, 1);
    });

    test("[P-status] status keeps the shell API 1 shape, with next.text from the parser", async () => {
      const st = await call("status", {}, ctx());
      assert.deepEqual(Object.keys(st).sort(), ["api", "app", "error", "items", "opencode", "starting", "version", "workspace"]);
      assert.equal(st.app, "eng-agents-dashboard");
      assert.equal(st.api, 1);
      assert.equal(st.version, oc.version);
      assert.equal(st.workspace, path.basename(ws.dir));
      assert.deepEqual(st.opencode, { connected: true, error: null });
      assert.equal(st.error, null);
      assert.deepEqual(st.starting, []);
      assert.deepEqual(st.items.map((i) => i.id).sort(), numbered.map((i) => i.id).sort());
      for (const want of numbered) {
        const got = st.items.find((i) => i.id === want.id);
        assert.deepEqual(Object.keys(got).sort(), ["agent", "autopilot", "blocked", "bucket", "id", "lane", "next", "paused", "stage", "tasks", "title", "waiting"]);
        assert.equal(got.title, want.title);
        assert.equal(got.lane, want.lane);
        assert.equal(got.bucket, want.bucket, `${want.id} bucket`);
        assert.equal(got.stage, want.next.stage, `${want.id} stage`);
        const text = want.paused ? "Resume this item" : want.next.text;
        assert.deepEqual(got.next, { command: want.next.command, action: want.next.action, text, needsYou: want.next.needsYou }, `${want.id} next`);
        assert.equal(got.paused, !!want.paused);
        assert.equal(got.blocked, !!want.blocked);
        assert.deepEqual(got.tasks, { done: want.tasks.done, total: want.tasks.total });
        assert.equal(got.agent, null);
        assert.equal(got.autopilot, null);
      }
    });

    test("[P-state] state has the model, step words, PR text and the live opencode state", async () => {
      const s = await call("state", {}, ctx());
      assert.ok(s.stepWords && s.stepWords.spec, "stepWords from New-Dashboard.ps1");
      const ship = s.items.find((i) => i.id === "41610");
      assert.equal(ship.pr.length, 1);
      assert.equal(ship.pr[0].repo, "gateway");
      assert.equal(ship.pr[0].branch, "dev/bug/41610-rate-limit-headers");
      assert.equal(ship.pr[0].title, "Send rate limit headers on every response");
      assert.match(ship.pr[0].description, /Adds the standard rate limit headers/);
      assert.ok(Array.isArray(s.activity));
      assert.equal(s.liveMode.error, null);
      assert.equal(s.liveMode.live.opencode.connected, true);
      assert.equal(s.liveMode.live.opencode.kind, kind);
      assert.match(s.liveMode.live.opencode.attach, /^opencode /, "the TUI command for the More menu");
      assert.equal("token" in s.liveMode, false);
    });

    test("[P-run] run starts a pipeline command in the item's session; do-task gets a fresh one", async () => {
      const r = await call("run", { folder: "41207-fix-login-timeout", command: "/do-task 41207 3" }, ctx());
      assert.match(r.session, /^ses_/);
      const sid = r.session;
      const created = fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").at(-1);
      assert.equal(created.title, "41207: /do-task 41207 3");
      if (kind === "v2") assert.equal(created.location.directory, ws.dir);
      await waitFor(() => fake.count(kind === "v1" ? `POST /session/${sid}/command` : `POST /api/session/${sid}/command`) === 1, "the command call");
      const body = fake.bodiesFor(kind === "v1" ? `POST /session/${sid}/command` : `POST /api/session/${sid}/command`)[0];
      assert.deepEqual(body, kind === "v1" ? { command: "do-task", arguments: "41207 3" } : { name: "do-task", text: "41207 3" });
      const links = JSON.parse(fs.readFileSync(path.join(ws.work, "_dashboard", "sessions.json"), "utf8"));
      assert.equal(links["41207-fix-login-timeout"].sessions.at(-1).id, sid);
      assert.equal(links["41207-fix-login-timeout"].sessions.at(-1).command, "/do-task 41207 3");

      // Busy: a second command for the same item waits.
      await rejects(call("run", { folder: "41207-fix-login-timeout", command: "/review 41207" }, ctx()), "conflict", /still working/);
      await finish(sid);
      // Idle: /review reuses the item's session.
      const again = await call("run", { folder: "41207-fix-login-timeout", command: "/review 41207" }, ctx());
      assert.equal(again.session, sid);
      await finish(sid);
      // do-task always gets a new one.
      const fresh = await call("run", { folder: "41207-fix-login-timeout", command: "/do-task 41207 3" }, ctx());
      assert.notEqual(fresh.session, sid);
      await finish(fresh.session);
    });

    test("[P-run] run refuses unknown items, non-commands and commands opencode does not have", async () => {
      await rejects(call("run", { folder: "nope", command: "/spec 1" }, ctx()), "not_found");
      await rejects(call("run", { folder: "41207-fix-login-timeout", command: "spec 41207" }, ctx()), "bad_request", /Not a command/);
      await rejects(call("run", { folder: "41207-fix-login-timeout", command: "/deploy 41207" }, ctx()), "bad_request", /no \/deploy command/);
    });

    test("[P-events] agent.done, live and model events, all small", async () => {
      const r = await call("run", { folder: "41455-audit-log-filter", command: "/spec 41455" }, ctx());
      await finish(r.session);
      await waitFor(() => f.rec.events.some((e) => e.event === "agent.done" && e.payload.session === r.session), "agent.done");
      const done = f.rec.events.filter((e) => e.event === "agent.done" && e.payload.session === r.session);
      assert.equal(done.length, 1, "one agent.done per turn");
      assert.deepEqual(done[0].payload, { folder: "41455-audit-log-filter", session: r.session, error: null });
      await waitFor(() => f.rec.events.some((e) => e.event === "live"), "live");
      const lastLive = f.rec.events.filter((e) => e.event === "live").at(-1).payload;
      assert.deepEqual(Object.keys(lastLive).sort(), ["autopilot", "busy", "connected", "error", "waiting"]);
      assert.ok(f.rec.events.some((e) => e.event === "model" && e.payload.items === expected.items.length));
      for (const e of f.rec.events) assert.ok(JSON.stringify(e.payload).length < 4096, `${e.event} payload is small`);
    });

    test("[P-start] start runs /start <id> <lane> in a new session and reports it as starting", async () => {
      const r = await call("start", { id: "50001", lane: "feature" }, ctx());
      const created = fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").at(-1);
      assert.equal(created.title, "50001: /start 50001 feature");
      await waitFor(() => fake.count(kind === "v1" ? `POST /session/${r.session}/command` : `POST /api/session/${r.session}/command`) === 1, "the /start call");
      const st = await call("status", {}, ctx());
      assert.deepEqual(st.starting, [{ id: "50001", agent: "busy", waiting: false, error: null }]);
      await rejects(call("start", { id: "50001", lane: "feature" }, ctx()), "conflict", /already starting/);
      await rejects(call("start", { id: "41207", lane: "bug" }, ctx()), "conflict", /already started/);
      // /start ended but its folder is not there yet: still listed, now idle.
      fake.send(busyEvent(kind, r.session));
      fake.send(idleEvent(kind, r.session));
      await waitFor(async () => (await call("status", {}, ctx())).starting[0]?.agent === "idle", "/start to end");
    });

    test("pr.review runs /pr-review <link> in a new session, listed until its pr-<id> folder exists", async () => {
      const link = "https://ado.example.test/tfs/Coll/Shop/_git/orders-api/pullrequest/812";
      await rejects(call("pr.review", { url: "https://github.com/owner/repo/pull/3" }, ctx()), "bad_request", /pullrequest/);
      const r = await call("pr.review", { url: link + "?_a=files" }, ctx());
      const route = kind === "v1" ? `POST /session/${r.session}/command` : `POST /api/session/${r.session}/command`;
      await waitFor(() => fake.count(route) === 1, "the /pr-review call");
      const args = (b) => (kind === "v1" ? b.arguments : b.text);
      const body = fake.bodiesFor(route).at(-1);
      assert.equal(kind === "v1" ? body.command : body.name, "pr-review");
      assert.equal(args(body), link, "the link without its query");
      let st = await call("state", {}, ctx());
      assert.ok(st.liveMode.live.others.some((o) => o.session === r.session && o.command === `/pr-review ${link}`), "listed in others");
      await rejects(call("pr.review", { url: link }, ctx()), "conflict", /already being reviewed/);
      // Get-PullRequest.ps1 writes the folder; the session joins it on the next read of .work.
      fs.mkdirSync(path.join(ws.dir, ".work", "pr-812"));
      fs.writeFileSync(path.join(ws.dir, ".work", "pr-812", "context.md"), "# Pull request 812: Add discount\n\n- Repo: orders-api (folder `orders-api`)\n- Source commit: 4b16cacb238ad944fc6f56fb40447dc4a6aff3fa\n");
      await call("refresh", {}, ctx());
      await waitFor(async () => (await call("state", {}, ctx())).liveMode.live.items["pr-812"]?.current === r.session, "the session to join pr-812");
      st = await call("state", {}, ctx());
      const item = st.items.find((i) => i.folder === "pr-812");
      assert.equal(item.kind, "pr");
      assert.equal(item.prReview.state, "Reviewing");
      await finish(r.session);
      const again = await call("pr.review", { url: link, again: true }, ctx());
      await waitFor(() => fake.bodiesFor(kind === "v1" ? `POST /session/${again.session}/command` : `POST /api/session/${again.session}/command`).length === 1, "the second call");
      assert.equal(fake.bodiesFor(kind === "v1" ? `POST /session/${again.session}/command` : `POST /api/session/${again.session}/command`).at(-1)[kind === "v1" ? "arguments" : "text"], `${link} again`);
      await finish(again.session);
      fs.rmSync(path.join(ws.dir, ".work", "pr-812"), { recursive: true, force: true });
    });

    test("docs.start and tsd.start run /docs and /tsd in a new session, joined to their folder once it exists", async () => {
      await rejects(call("tsd.start", { target: "../etc" }, ctx()), "bad_request", /product name or repo folders/);
      await rejects(call("docs.start", { target: "   " }, ctx()), "bad_request", /what to document/);
      const route = (sid) => (kind === "v1" ? `POST /session/${sid}/command` : `POST /api/session/${sid}/command`);
      const args = (b) => (kind === "v1" ? b.arguments : b.text);
      const name = (b) => (kind === "v1" ? b.command : b.name);
      const d = await call("docs.start", { target: "How to run\nthe gateway locally" }, ctx());
      await waitFor(() => fake.count(route(d.session)) === 1, "the /docs call");
      assert.equal(name(fake.bodiesFor(route(d.session)).at(-1)), "docs");
      assert.equal(args(fake.bodiesFor(route(d.session)).at(-1)), "How to run the gateway locally --name how-run-gateway-locally", "one line, with the folder name Workshop picked (1.36.0)");
      const t = await call("tsd.start", { target: "  Billing   gateway " }, ctx());
      await waitFor(() => fake.count(route(t.session)) === 1, "the /tsd call");
      assert.equal(name(fake.bodiesFor(route(t.session)).at(-1)), "tsd");
      assert.equal(args(fake.bodiesFor(route(t.session)).at(-1)), "Billing gateway");
      let st = await call("state", {}, ctx());
      assert.ok(st.liveMode.live.others.some((o) => o.session === d.session && o.command === "/docs How to run the gateway locally --name how-run-gateway-locally"), "listed in others until its folder exists");
      // An older Tandem names the folder itself: the run still joins the first new docs- folder.
      fs.mkdirSync(path.join(ws.dir, ".work", "docs-run-gateway-locally"));
      fs.writeFileSync(path.join(ws.dir, ".work", "docs-run-gateway-locally", "sources.md"), "| Claim | Source |\n");
      await call("refresh", {}, ctx());
      await waitFor(async () => (await call("state", {}, ctx())).liveMode.live.items["docs-run-gateway-locally"]?.current === d.session, "the /docs session to join its folder");
      st = await call("state", {}, ctx());
      assert.equal(st.items.find((i) => i.folder === "docs-run-gateway-locally").kind, "docs");
      await finish(d.session);
      await finish(t.session);
      fs.rmSync(path.join(ws.dir, ".work", "docs-run-gateway-locally"), { recursive: true, force: true });
    });

    test("spike with a log: makes spike-log-<name> with log.md (secrets masked) and runs /spike <folder> --log", async () => {
      await rejects(call("spike", {}, ctx()), "bad_request", /what to investigate/);
      await rejects(call("spike", { log: "x".repeat(100001) }, ctx()), "bad_request");
      const route = (sid) => (kind === "v1" ? `POST /session/${sid}/command` : `POST /api/session/${sid}/command`);
      const args = (b) => (kind === "v1" ? b.arguments : b.text);
      const log = "2026-11-16 07:01:02 ERROR Request failed\r\nSystem.TimeoutException: The operation has timed out.\n   at Eligibility.Client.Check() in Client.cs:line 42\nconn: Server=db;Password=hunter2;User=svc\nuser jane@example.com";
      const r = await call("spike", { log, where: "eligibility-api, production", timebox: "1h" }, ctx());
      assert.equal(r.folder, "spike-log-timeout-operation-has-timed-out");
      await waitFor(() => fake.count(route(r.session)) === 1, "the /spike call");
      assert.equal(args(fake.bodiesFor(route(r.session)).at(-1)), `${r.folder} --log --timebox 1h`);
      const md = fs.readFileSync(path.join(ws.dir, ".work", r.folder, "log.md"), "utf8");
      assert.match(md, /^# Error log\n\nPasted in Builds on \d{4}-\d{2}-\d{2}\. 2 values that looked like secrets or email addresses were masked\.\n\nWhere: eligibility-api, production\n\n````text\n2026-11-16 07:01:02 ERROR/);
      assert.ok(!md.includes("hunter2") && !md.includes("jane@example.com") && !md.includes("\r"), "masked, one line ending");
      assert.match(md, /at Eligibility\.Client\.Check\(\) in Client\.cs:line 42/);
      const again = await call("spike", { log }, ctx());
      assert.equal(again.folder, "spike-log-timeout-operation-has-timed-out-2", "never reuses a folder");
      await finish(r.session);
      await finish(again.session);
      for (const f of [r.folder, again.folder]) fs.rmSync(path.join(ws.dir, ".work", f), { recursive: true, force: true });
    });

    test("oneonone.draft runs /one-on-one <packet path> in a new session; oneonone.result reads draft.md back", async () => {
      const args = { personId: "p_test1", date: "2026-11-03" };
      const dir = path.join(ctx().home, "data", "_connectors", "opencode", "oneonones", "p_test1-2026-11-03");
      fs.rmSync(dir, { recursive: true, force: true });
      assert.deepEqual(await call("oneonone.result", args, ctx()), { state: "none" });
      const r = await call("oneonone.draft", { ...args, packet: "# 1:1 packet\n" }, ctx());
      const route = kind === "v1" ? `POST /session/${r.session}/command` : `POST /api/session/${r.session}/command`;
      await waitFor(() => fake.count(route) === 1, "the /one-on-one call");
      const body = fake.bodiesFor(route).at(-1);
      assert.equal(kind === "v1" ? body.command : body.name, "one-on-one");
      assert.equal(kind === "v1" ? body.arguments : body.text, path.join(dir, "packet.md"), "the packet path, outside the workspace");
      assert.ok(!path.join(dir, "packet.md").startsWith(ws.dir), "never in the code workspace");
      assert.equal(fs.readFileSync(path.join(dir, "packet.md"), "utf8"), "# 1:1 packet\n");
      const st = await call("state", {}, ctx());
      assert.ok(st.liveMode.live.others.some((o) => o.session === r.session), "listed in others, so Dispatch shows its prompts");
      await rejects(call("oneonone.draft", { ...args, packet: "again" }, ctx()), "conflict", /already running/);
      fs.writeFileSync(path.join(dir, "draft.md"), "## Questions to ask\n\n1. What is in the way?\n");
      await finish(r.session);
      const done = await call("oneonone.result", args, ctx());
      assert.equal(done.state, "done");
      assert.match(done.text, /What is in the way/);
      fs.rmSync(dir, { recursive: true, force: true });
    });

    test("oneonone.tidy prompts people-prep in a new listed session; oneonone.tidyResult reads draft.md back", async () => {
      const args = { personId: "p_test1", date: "2026-11-03" };
      const dir = path.join(ctx().home, "data", "_connectors", "opencode", "oneonones", "p_test1-2026-11-03-tidy");
      fs.rmSync(dir, { recursive: true, force: true });
      assert.deepEqual(await call("oneonone.tidyResult", args, ctx()), { state: "none" });
      const r = await call("oneonone.tidy", { ...args, notes: "- them to share the runbook\n" }, ctx());
      const route = kind === "v1" ? `POST /session/${r.session}/prompt_async` : `POST /api/session/${r.session}/prompt`;
      await waitFor(() => fake.count(route) === 1, "the people-prep message");
      const body = fake.bodiesFor(route).at(-1);
      assert.equal(body.agent, "people-prep");
      const text = kind === "v1" ? body.parts[0].text : body.text;
      assert.ok(text.includes(path.join(dir, "notes.md")), "names the notes file, outside the workspace");
      assert.ok(!dir.startsWith(ws.dir), "never in the code workspace");
      assert.equal(fs.readFileSync(path.join(dir, "notes.md"), "utf8"), "- them to share the runbook\n");
      const st = await call("state", {}, ctx());
      assert.ok(st.liveMode.live.others.some((o) => o.session === r.session), "listed in others, so Dispatch shows its prompts");
      fs.writeFileSync(path.join(dir, "draft.md"), "## Follow-ups\n\n- [ ] (them) Share the runbook\n\n## Wins\n\nNothing in the notes.\n");
      await finish(r.session);
      const done = await call("oneonone.tidyResult", args, ctx());
      assert.equal(done.state, "done");
      assert.match(done.text, /Share the runbook/);
      fs.rmSync(dir, { recursive: true, force: true });
    });

    test("pr.reviewAll queues PRs and runs /pr-review on them one at a time; stop, clear and the inbox", async () => {
      const link = (n) => `https://ado.example.test/tfs/Coll/Shop/_git/orders-api/pullrequest/${n}`;
      await rejects(call("pr.reviewAll", { prs: [{ url: "https://github.com/owner/repo/pull/3" }] }, ctx()), "bad_request", /pull request links/);
      const r = await call("pr.reviewAll", { prs: [{ url: link(901), title: "First" }, { url: link(902), waiting: true }, { url: link(903) }] }, ctx());
      assert.deepEqual(r.added, ["901", "903"]);
      assert.deepEqual(r.skipped.map((s) => s.id), ["902"]);
      const route = kind === "v1" ? /^POST \/session\/[^/]+\/command$/ : /^POST \/api\/session\/[^/]+\/command$/;
      const reviewCalls = () => fake.state.bodies.filter((x) => route.test(x.route) && JSON.stringify(x.body).includes("pullrequest/90"));
      await waitFor(() => reviewCalls().length === 1, "the first /pr-review");
      assert.match(JSON.stringify(reviewCalls()[0].body), /pullrequest\/901 run/, "prReviews.runChecks (on by default) runs the tests too");
      let q = (await call("state", {}, ctx())).liveMode.live.prQueue;
      assert.equal(q.status, "running");
      assert.deepEqual(q.items.map((i) => [i.id, i.state]), [["901", "running"], ["903", "queued"]]);
      await new Promise((res) => setTimeout(res, 300));
      assert.equal(reviewCalls().length, 1, "one at a time");
      assert.deepEqual(await call("pr.queue.stop", {}, ctx()), { ok: true });
      q = (await call("state", {}, ctx())).liveMode.live.prQueue;
      assert.equal(q.status, "stopped");
      assert.equal(q.items[1].state, "skipped");
      await finish(q.items[0].session);
      await waitFor(async () => (await call("state", {}, ctx())).liveMode.live.prQueue.items[0].state !== "running", "the first review to end");
      assert.equal(reviewCalls().length, 1, "nothing starts after a stop");
      assert.deepEqual(await call("pr.queue.clear", {}, ctx()), { ok: true });
      assert.equal((await call("state", {}, ctx())).liveMode.live.prQueue.status, "idle");
      const saved = await call("pr.inbox.save", { prs: [{ url: link(904), commit: "abcdef1234567", tier: "pool" }] }, ctx());
      assert.deepEqual(saved, { ok: true, count: 1, queued: ["904"] }, "prReviews.onSync (on by default) queues it at once");
      assert.equal((await call("state", {}, ctx())).liveMode.live.prQueue.inbox.count, 1);
      await waitFor(() => reviewCalls().length === 2, "the /pr-review for 904");
      const rv = await call("pr.reviews", { ids: [904, "905"] }, ctx());
      assert.equal(rv.onSync, true);
      assert.deepEqual(rv.prs.map((p) => [p.id, p.state]), [["904", "running"], ["905", "none"]]);
      assert.deepEqual((await call("pr.inbox.save", { prs: [{ url: link(904), commit: "abcdef1234567" }] }, ctx())).queued, [], "the same commit is not queued twice");
      const s904 = (await call("state", {}, ctx())).liveMode.live.prQueue.items.find((i) => i.id === "904").session;
      await finish(s904);
      await waitFor(async () => (await call("pr.reviews", { ids: [904] }, ctx())).prs[0].state !== "running", "the 904 review to end");
    });

    test("projects: create, start a described run in one, see it in state, move it, remove the project", async () => {
      const { project } = await call("project.create", { name: "Orders", instructions: "Run the repo's tests first." }, ctx());
      assert.equal(project.id, "p-orders");
      await waitFor(() => f.rec.events.some((e) => e.event === "projects"), "the projects event");
      const r = await call("start.local", { title: "Add CSV export", lane: "feature", project: project.id }, ctx());
      assert.equal(r.project, project.id);
      const wi = fs.readFileSync(path.join(ws.dir, ".work", r.folder, "workitem.md"), "utf8");
      assert.match(wi, /## Extra context from the engineer\n\nProject: Orders\n\nRun the repo's tests first\./);
      let st = await call("state", {}, ctx());
      assert.deepEqual(st.projects.projects.map((p) => p.id), ["inbox", "p-orders"]);
      assert.equal(st.projects.runs[r.folder], project.id);
      await call("run.assign", { folder: "41207-fix-login-timeout", project: project.id }, ctx());
      await rejects(call("run.assign", { folder: "nope", project: project.id }, ctx()), "not_found", /No work item folder/);
      await rejects(call("start.local", { title: "X", lane: "feature", project: "p-missing" }, ctx()), "not_found", /No project/);
      assert.deepEqual(await call("project.delete", { id: project.id }, ctx()), { ok: true, movedToInbox: 2 });
      st = await call("state", {}, ctx());
      assert.deepEqual(st.projects.runs, {});
      await finish(r.session);
    });

    test("[P-reply] reply sends text to the session, and a /command to the item's pipeline", async () => {
      const r = await call("run", { folder: "41300-export-retry-fails", command: "/bug 41300" }, ctx());
      await finish(r.session);
      await call("reply", { session: r.session, text: "Use the second approach." }, ctx());
      const route = kind === "v1" ? `POST /session/${r.session}/prompt_async` : `POST /api/session/${r.session}/prompt`;
      assert.deepEqual(fake.bodiesFor(route).at(-1), kind === "v1" ? { parts: [{ type: "text", text: "Use the second approach." }] } : { text: "Use the second approach." });
      await finish(r.session);
      const viaReply = await call("reply", { session: r.session, text: "/review 41300" }, ctx());
      assert.equal(viaReply.session, r.session, "a /command reply runs in the item's session");
      await finish(r.session);
      await rejects(call("reply", { session: "ses_unknown", text: "hi" }, ctx()), "not_found");
      await rejects(call("reply", { session: r.session, text: "   " }, ctx()), "bad_request");
    });

    test("[P-answer] permission prompts: shown with their item, agent.waiting, answered", async () => {
      const r = await call("run", { folder: "41610-rate-limit-headers", command: "/pr 41610" }, ctx());
      const sid = r.session;
      if (kind === "v1") {
        const p = { id: "per_1", sessionID: sid, permission: "bash", patterns: ["git push"], metadata: { command: "git push" } };
        fake.state.permissions.push(p);
        fake.send({ type: "permission.asked", properties: p });
      } else {
        fake.state.permissions.push({ id: "per_1", sessionID: sid, action: "bash", resources: ["git push"], save: [], metadata: { command: "git push" } });
        fake.send({ type: "permission.asked", data: { sessionID: sid }, location: { directory: ws.dir } });
      }
      const p = await waitFor(async () => (await live()).permissions.find((x) => x.id === "per_1"), "the permission prompt");
      assert.equal(p.folder, "41610-rate-limit-headers");
      assert.equal(p.title, "git push");
      const waitEv = await waitFor(() => f.rec.events.find((e) => e.event === "agent.waiting" && e.payload.kind === "permission"), "agent.waiting");
      assert.deepEqual(waitEv.payload, { folder: "41610-rate-limit-headers", session: sid, kind: "permission", question: "git push" });
      const st = await call("status", {}, ctx());
      assert.equal(st.items.find((i) => i.id === "41610").waiting, true);
      await rejects(call("answer", { kind: "permission", id: "per_1", reply: "sometimes" }, ctx()), "bad_request");
      await call("answer", { kind: "permission", id: "per_1", reply: "once" }, ctx());
      if (kind === "v1") assert.deepEqual(fake.bodiesFor(`POST /session/${sid}/permissions/per_1`), [{ response: "once" }]);
      else assert.deepEqual(fake.bodiesFor(`POST /api/session/${sid}/permission/per_1/reply`), [{ decision: "once" }]);
      assert.equal((await live()).permissions.length, 0);
      await rejects(call("answer", { kind: "permission", id: "per_1", reply: "once" }, ctx()), "not_found", /already answered/);
      await finish(sid);
    });

    test("[P-answer] questions: shown, answered by label, or dismissed", async () => {
      const r = await call("run", { folder: "41455-audit-log-filter", command: "/spec 41455" }, ctx());
      const sid = r.session;
      const ask = (id) => {
        if (kind === "v1") {
          const q = { id, sessionID: sid, questions: [{ header: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "dev" }] }] };
          fake.state.forms.push(q);
          fake.send({ type: "question.asked", properties: q });
        } else {
          fake.state.forms.push({ id, sessionID: sid, title: "Branch", fields: [{ key: "branch", title: "Branch", description: "Which branch?", type: "select", options: [{ label: "Main", value: "main" }, { label: "Dev", value: "dev" }] }] });
          fake.send({ type: "form.created", data: { sessionID: sid }, location: { directory: ws.dir } });
        }
      };
      ask("que_1");
      const q = await waitFor(async () => (await live()).questions.find((x) => x.id === "que_1"), "the question");
      assert.equal(q.folder, "41455-audit-log-filter");
      assert.equal(q.questions[0].question, "Which branch?");
      await waitFor(() => f.rec.events.find((e) => e.event === "agent.waiting" && e.payload.kind === "question"), "agent.waiting");
      await call("answer", { kind: "question", id: "que_1", answers: [[kind === "v1" ? "dev" : "Dev"]] }, ctx());
      if (kind === "v1") assert.deepEqual(fake.bodiesFor("POST /question/que_1/reply"), [{ answers: [["dev"]] }]);
      else assert.deepEqual(fake.bodiesFor(`POST /api/session/${sid}/form/que_1/reply`), [{ answer: { branch: "dev" } }]);
      ask("que_2");
      await waitFor(async () => (await live()).questions.find((x) => x.id === "que_2"), "the second question");
      await call("answer", { kind: "question", id: "que_2", reject: true }, ctx());
      assert.equal(fake.count(kind === "v1" ? "POST /question/que_2/reject" : `DELETE /api/session/${sid}/form/que_2`), 1);
      await finish(sid);
    });

    test("[P-abort] abort stops the session", async () => {
      const r = await call("run", { folder: "41207-fix-login-timeout", command: "/do-task 41207 3" }, ctx());
      await call("abort", { session: r.session }, ctx());
      assert.equal(fake.count(kind === "v1" ? `POST /session/${r.session}/abort` : `POST /api/session/${r.session}/interrupt`), 1);
      await finish(r.session);
    });

    test("[P-terminal] terminal refuses a bad session id; on Linux with no terminal program it says to copy the command", async () => {
      await rejects(call("terminal", { session: "ses_1; rm -rf ~" }, ctx()), "bad_request", /Bad session id/);
      const s = await call("state", {}, ctx());
      assert.equal(s.liveMode.live.canOpenTerminal, process.platform === "win32" || process.platform === "darwin" || !!linuxTerminal());
      // A real window: tests/console-window.win.mjs on CI's Windows runner (1.37.0), macOS by hand (PARITY.md).
      if (process.platform === "linux") {
        const path = process.env.PATH;
        process.env.PATH = "/nothing-here";
        try { await rejects(call("terminal", {}, ctx()), "bad_request", /Copy the command instead/); }
        finally { process.env.PATH = path; }
      }
    });

    test("[P-autopilot] autopilot runs the next step in a fresh session and stops when asked", async () => {
      await rejects(call("autopilot", { folder: "41455-audit-log-filter", action: "start" }, ctx()), "conflict", /paused/);
      await rejects(call("autopilot", { folder: "41300-export-retry-fails", action: "start" }, ctx()), "conflict", /bug.md is approved/);
      const before = fake.state.sessions.size;
      await call("autopilot", { folder: "41207-fix-login-timeout", action: "start" }, ctx());
      assert.equal(fake.state.sessions.size, before + 1, "a new session for the step");
      const created = fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").at(-1);
      assert.equal(created.title, "41207: /do-task 41207 3");
      const st = await call("status", {}, ctx());
      assert.deepEqual(st.items.find((i) => i.id === "41207").autopilot, { status: "running", message: null });
      await rejects(call("run", { folder: "41207-fix-login-timeout", command: "/review 41207" }, ctx()), "conflict", /Autopilot is running/);
      assert.ok(f.rec.events.some((e) => e.event === "autopilot" && e.payload.folder === "41207-fix-login-timeout" && e.payload.status === "running"));
      await call("autopilot", { folder: "41207-fix-login-timeout", action: "stop" }, ctx());
      assert.ok(f.rec.events.some((e) => e.event === "autopilot" && e.payload.status === "stopped"));
      const saved = JSON.parse(fs.readFileSync(path.join(ws.work, "_dashboard", "autopilot.json"), "utf8"));
      assert.equal(saved["41207-fix-login-timeout"].status, "stopped");
      await call("autopilot", { folder: "41207-fix-login-timeout", action: "dismiss" }, ctx());
      const sid = (await call("state", {}, ctx())).liveMode.live.items["41207-fix-login-timeout"].current;
      await finish(sid);
    });

    test("[P-autopilot] Approve and build approves the bug analysis first", async () => {
      await call("autopilot", { folder: "41300-export-retry-fails", action: "approve-start" }, ctx());
      const created = fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").at(-1);
      assert.equal(created.title, "41300: /approve 41300 bug");
      await call("autopilot", { folder: "41300-export-retry-fails", action: "stop" }, ctx());
      const sid = (await call("state", {}, ctx())).liveMode.live.items["41300-export-retry-fails"].current;
      await finish(sid);
    });

    test("[P-autopilot] a model error runs the step again, twice, then waits; Resume after a failed approve approves again", async () => {
      const saved = { ...autoTiming };
      autoTiming.retryDelays = [30, 30];
      try {
        const titles = () => fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").map((b) => b.title);
        const auto = async () => (await call("state", {}, ctx())).liveMode.live.autopilot["41300-export-retry-fails"];
        const fail = async () => {
          const sid = (await auto()).session;
          fake.send(busyEvent(kind, sid));
          await waitFor(async () => (await live()).sessions[sid]?.status === "busy", "the step to be busy");
          for (const ev of failEvents(kind, sid, "model server error")) fake.send(ev);
          return sid;
        };
        const n0 = titles().filter((t) => t === "41300: /approve 41300 bug").length;
        await call("autopilot", { folder: "41300-export-retry-fails", action: "approve-start" }, ctx());
        for (let i = 1; i <= 2; i++) {
          const sid = await fail();
          await waitFor(async () => (await auto()).session !== sid, `retry ${i} to start`);
          assert.equal((await auto()).status, "running");
        }
        assert.equal(titles().filter((t) => t === "41300: /approve 41300 bug").length, n0 + 3, "the same step, three tries");
        await fail();
        await waitFor(async () => (await auto()).status === "waiting", "autopilot to wait after the last try");
        assert.match((await auto()).message, /model server error\. It failed 3 times\. .*Resume/);
        // The plan is still a draft; Resume approves it first instead of refusing.
        await call("autopilot", { folder: "41300-export-retry-fails", action: "resume" }, ctx());
        assert.equal(titles().filter((t) => t === "41300: /approve 41300 bug").length, n0 + 4);
        await call("autopilot", { folder: "41300-export-retry-fails", action: "stop" }, ctx());
        await call("autopilot", { folder: "41300-export-retry-fails", action: "dismiss" }, ctx());
        await finish((await call("state", {}, ctx())).liveMode.live.items["41300-export-retry-fails"].current);
      } finally {
        Object.assign(autoTiming, saved);
      }
    });

    test("[P-autopilot] the watchdog carries on after a missed idle, and stops a stalled step", async () => {
      const saved = { ...autoTiming };
      autoTiming.missedIdleMs = 0;
      autoTiming.retryDelays = [60e3];
      try {
        const titles = () => fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").map((b) => b.title);
        const auto = async () => (await call("state", {}, ctx())).liveMode.live.autopilot["41207-fix-login-timeout"];
        await call("autopilot", { folder: "41207-fix-login-timeout", action: "start" }, ctx());
        const first = (await auto()).session;
        // The step ended while the event stream was down: opencode says idle, autopilot never heard it.
        sessions.get(first).status = "idle";
        const n = titles().length;
        autoWatch();
        autoWatch();
        await waitFor(async () => (await auto()).session !== first, "autopilot to carry on");
        assert.equal(titles().length, n + 1, "the next step (here the same one again, in a fresh session)");
        // No word from opencode on the new step for longer than the stall time: stopped and tried again later.
        const second = (await auto()).session;
        const aborts = () => fake.state.requests.filter((r) => r.includes(second) && /abort|interrupt/.test(r)).length;
        autoWatch(Date.now() + 29 * 60e3);
        assert.equal((await auto()).message, null, "not stalled yet");
        autoWatch(Date.now() + 31 * 60e3);
        await waitFor(() => aborts() === 1, "the stalled step to be stopped");
        assert.match((await auto()).message, /no word from the model for 30 minutes\. Trying again at .* \(1 of 2\)/);
        assert.equal((await auto()).status, "running");
        await call("autopilot", { folder: "41207-fix-login-timeout", action: "stop" }, ctx());
        await call("autopilot", { folder: "41207-fix-login-timeout", action: "dismiss" }, ctx());
        for (const sid of [first, second]) sessions.get(sid).status = "busy";
        await finish(second);
        await finish(first);
      } finally {
        Object.assign(autoTiming, saved);
      }
    });

    test("[P-autopilot] builds over the limit queue, and a hands-off Quick change approves itself only with auto", async () => {
      const titles = () => fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").map((b) => b.title);
      const st0 = await call("state", {}, ctx());
      assert.deepEqual(st0.autopilotOptions, { maxRuns: 2, quickHandsOff: true, fairSlots: true, factory: { taskFileCap: 6, quickTasks: 3, retries: 3, autoFix: "should-fix", reviewRounds: 2, uiChecks: true, regression: true, uiCheckPerTask: true, modelSeesImages: false, worktrees: "always", publish: "pr", mergeOnly: "" } });
      // A second buildable item: a copy of 41207 (the example's only one that is not blocked).
      fs.cpSync(path.join(ws.work, "41207-fix-login-timeout"), path.join(ws.work, "41208-copy-of-login"), { recursive: true });
      await call("refresh", {}, ctx());
      await call("autopilot", { folder: "41207-fix-login-timeout", action: "start" }, ctx());
      await call("autopilot", { folder: "41208-copy-of-login", action: "start" }, ctx());
      const q = await call("autopilot", { folder: "41720-show-item-count", action: "start" }, ctx());
      assert.deepEqual(q, { ok: true, queued: true });
      let auto = (await call("state", {}, ctx())).liveMode.live.autopilot;
      assert.equal(auto["41720-show-item-count"].status, "queued");
      assert.match(auto["41720-show-item-count"].message, /Queued: 2 builds are running/);
      await rejects(call("autopilot", { folder: "41720-show-item-count", action: "start" }, ctx()), "conflict", /already queued/);
      // A slot frees up: the queued Quick change starts, approving its draft plan in auto mode (review by exception).
      await call("autopilot", { folder: "41207-fix-login-timeout", action: "stop" }, ctx());
      await waitFor(async () => (await call("state", {}, ctx())).liveMode.live.autopilot["41720-show-item-count"].status === "running", "the queued build to start");
      await waitFor(() => titles().includes("41720: /approve 41720 quick auto"), "the auto approval to run");
      for (const fd of ["41208-copy-of-login", "41720-show-item-count"]) await call("autopilot", { folder: fd, action: "stop" }, ctx());
      // Each build's session is linked to its folder a moment after it starts (slower on Windows): wait for all three.
      const FDS = ["41207-fix-login-timeout", "41208-copy-of-login", "41720-show-item-count"];
      await waitFor(async () => { const l = (await call("state", {}, ctx())).liveMode.live; return FDS.every((fd) => l.items[fd] && l.items[fd].current); }, "every build's session to be linked");
      const live = (await call("state", {}, ctx())).liveMode.live;
      for (const fd of ["41207-fix-login-timeout", "41208-copy-of-login", "41720-show-item-count"]) {
        await call("autopilot", { folder: fd, action: "dismiss" }, ctx());
        await finish(live.items[fd].current);
      }
      fs.rmSync(path.join(ws.work, "41208-copy-of-login"), { recursive: true });
      await call("refresh", {}, ctx());
    });

    test("[P-epics] Build the epic starts its stories hands-off in order; Onboard runs /onboard-product and shows its steps", async () => {
      const titles = () => fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").map((b) => b.title);
      const story = (id, n, deps) => `# Work item ${id}: Story ${n}\n\n- Type: Feature\n- Source: Local (no tracker item)\n- Epic: scope-ws\n- Story: ${n}\n- Depends on: ${deps}\n- Repos: gateway\n- Areas: gateway/src\n- Breakdown: approved 2026-11-19\n\n## Description\n\nx\n`;
      fs.mkdirSync(path.join(ws.work, "scope-ws"), { recursive: true });
      fs.writeFileSync(path.join(ws.work, "scope-ws", "epics.md"), "# Epics: ws\n");
      for (const [f, id, n, deps] of [["L50-create-workspace", "L50", "1.1", "none"], ["L51-invite-members", "L51", "1.2", "L50"]]) {
        fs.mkdirSync(path.join(ws.work, f), { recursive: true });
        fs.writeFileSync(path.join(ws.work, f, "workitem.md"), story(id, n, deps));
      }
      await call("refresh", {}, ctx());
      let st = await call("state", {}, ctx());
      const l51 = st.items.find((i) => i.id === "L51");
      assert.deepEqual(l51.story, { epic: "scope-ws", story: "1.2", dependsOn: ["L50"], repos: ["gateway"], areas: ["gateway/src"], breakdown: true });
      assert.equal(st.items.find((i) => i.id === "41207").story, undefined, "only items with an Epic line have a story");
      await rejects(call("epic.build", { folder: "41207-fix-login-timeout" }, ctx()), "bad_request", /not an epic/);
      const r = await call("epic.build", { folder: "scope-ws" }, ctx());
      assert.equal(r.split, false, "the stories exist, so no /backlog");
      assert.deepEqual(r.started, ["L50-create-workspace", "L51-invite-members"]);
      await waitFor(() => titles().includes("L50: /start L50 feature auto"), "the first story to start on its own");
      const auto = (await call("state", {}, ctx())).liveMode.live.autopilot;
      assert.equal(auto["L51-invite-members"].status, "queued");
      assert.equal(auto["L51-invite-members"].after, "L50-create-workspace", "a story builds after the one it depends on");
      st = await call("state", {}, ctx());
      const epic = st.epics.find((e) => e.folder === "scope-ws");
      assert.deepEqual(epic.stories.map((x) => [x.id, x.story, x.auto]), [["L50", "1.1", "running"], ["L51", "1.2", "queued"]]);
      assert.equal(epic.total, 2);
      assert.ok(JSON.parse(fs.readFileSync(path.join(ws.work, "_dashboard", "epics.json"), "utf8")).epics["scope-ws"]);
      for (const fd of ["L50-create-workspace", "L51-invite-members"]) await call("autopilot", { folder: fd, action: "stop" }, ctx());
      await waitFor(async () => !!(await call("state", {}, ctx())).liveMode.live.items["L50-create-workspace"], "the story's session to be linked");
      const live = (await call("state", {}, ctx())).liveMode.live;
      for (const fd of ["L50-create-workspace", "L51-invite-members"]) await call("autopilot", { folder: fd, action: "dismiss" }, ctx());
      await finish(live.items["L50-create-workspace"].current);
      // Onboarding: /onboard-product, then Tandem's file lights up the steps.
      // 1.46.0: a double-click starts one run, not two.
      const twice = await Promise.allSettled([call("product.onboard", { product: "Portal" }, ctx()), call("product.onboard", { product: "Portal" }, ctx())]);
      assert.deepEqual(twice.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
      assert.match(twice.find((r) => r.status === "rejected").reason.message, /Already onboarding Portal/);
      await waitFor(() => titles().includes("/onboard-product Portal"), "/onboard-product to run");
      assert.equal(titles().filter((t) => t === "/onboard-product Portal").length, 1, "one /onboard-product session");
      fs.mkdirSync(path.join(ws.work, "_onboarding"), { recursive: true });
      fs.writeFileSync(path.join(ws.work, "_onboarding", "portal.md"), "# Onboarding: Portal\n\n- Product: Portal\n- Scan: done 2026-11-19 | gateway\n- Trial: L52\n");
      fs.writeFileSync(path.join(ws.work, "gaps.md"), "# Knowledge gaps\n\n- G1 | 2026-11-19 | repo | Portal | /onboard-product | What builds gateway? | dotnet build | open\n");
      await call("refresh", {}, ctx());
      st = await call("state", {}, ctx());
      const ob = st.onboarding.find((o) => o.product === "Portal");
      assert.deepEqual(ob.steps.map((x) => [x.id, x.st]), [["add", "done"], ["scan", "done"], ["gaps", "now"], ["trial", "now"], ["live", "next"]]);
      assert.equal(ob.gaps, 1);
      assert.deepEqual(ob.repos, ["gateway"]);
      await call("onboarding.dismiss", { product: "Portal" }, ctx());
      assert.equal((await call("state", {}, ctx())).onboarding.length, 0);
      // Regression tests (1.26.0): /cover, then its coverage item builds hands-off in the quick lane.
      await call("tests.cover", { product: "Portal", area: "orders" }, ctx());
      await waitFor(() => titles().includes("/cover Portal -- orders"), "/cover to run");
      // Release check (1.45.0): /validate on a branch; a bad branch name is refused before anything runs.
      await call("ship.validate", { product: "Portal", ref: "release/12-10" }, ctx());
      await waitFor(() => titles().includes("/validate Portal -- release/12-10"), "/validate to run");
      await assert.rejects(call("ship.validate", { product: "Portal", ref: "x; rm -rf" }, ctx()), /branch name/);
      fs.mkdirSync(path.join(ws.work, "L53-regression-tests-gateway"), { recursive: true });
      fs.writeFileSync(path.join(ws.work, "L53-regression-tests-gateway", "workitem.md"), "# Work item L53: Regression tests for gateway\n\n- Type: Feature\n- Source: Local (no tracker item)\n- Repos: gateway\n- Coverage: Portal\n\n## Description\n\nx\n");
      await call("refresh", {}, ctx());
      assert.equal((await call("state", {}, ctx())).items.find((i) => i.id === "L53").coverage, "Portal");
      await waitFor(() => titles().includes("L53: /start L53 quick auto"), "the coverage item to start on its own");
      await call("autopilot", { folder: "L53-regression-tests-gateway", action: "stop" }, ctx());
      fs.rmSync(path.join(ws.work, "L53-regression-tests-gateway"), { recursive: true });
      for (const f of ["L50-create-workspace", "L51-invite-members", "scope-ws", "_onboarding"]) fs.rmSync(path.join(ws.work, f), { recursive: true });
      fs.rmSync(path.join(ws.work, "gaps.md"));
      await call("refresh", {}, ctx());
    });

    test("[P-epics] a story's drafted plan is approved with /approve <id> spec auto (held only on drift)", async () => {
      const titles = () => fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").map((b) => b.title);
      const f = path.join(ws.work, "L60-story-plan");
      fs.mkdirSync(f, { recursive: true });
      fs.writeFileSync(path.join(f, "workitem.md"), "# Work item L60: Story plan\n\n- Type: Feature\n- Epic: scope-x\n- Story: 1.1\n- Depends on: none\n- Breakdown: approved 2026-11-19\n");
      fs.writeFileSync(path.join(f, "repos.md"), "# Repos\n\n- Lane: feature\n\n| Repo | Branch | Why |\n|---|---|---|\n| gateway | dev/feature/L60-story-plan | x |\n");
      for (const n of ["spec", "plan"]) fs.writeFileSync(path.join(f, `${n}.md`), `# ${n}\n\nStatus: DRAFT\n`);
      fs.writeFileSync(path.join(f, "tasks.md"), "# Tasks\n\n## [ ] Task 1: x\n");
      await call("refresh", {}, ctx());
      await call("autopilot", { folder: "L60-story-plan", action: "start" }, ctx());
      await waitFor(() => titles().includes("L60: /approve L60 spec auto"), "the story's plan to be approved by exception");
      await call("autopilot", { folder: "L60-story-plan", action: "stop" }, ctx());
      await waitFor(async () => !!(await call("state", {}, ctx())).liveMode.live.items["L60-story-plan"], "the session to be linked");
      const live = (await call("state", {}, ctx())).liveMode.live;
      await call("autopilot", { folder: "L60-story-plan", action: "dismiss" }, ctx());
      await finish(live.items["L60-story-plan"].current);
      fs.rmSync(f, { recursive: true });
      await call("refresh", {}, ctx());
    });

    test("[P-observations] Tandem's observations show in state and can be dismissed", async () => {
      fs.writeFileSync(path.join(ws.work, "observations.md"), "# Observations\n\n- O1 | 2026-11-18 | bug | gateway | 41207 | Timeout is swallowed in RetryPolicy\n- O2 | 2026-11-18 | docs | - | - | README still says Node 18\nnot a line\n");
      let obs = (await call("state", {}, ctx())).observations;
      assert.deepEqual(obs.open.map((o) => o.id), ["O2", "O1"], "newest first");
      assert.deepEqual(obs.open[1], { id: "O1", n: 1, date: "2026-11-18", kind: "bug", repo: "gateway", source: "41207", text: "Timeout is swallowed in RetryPolicy" });
      assert.equal(obs.open[0].repo, null);
      await rejects(call("observation.dismiss", { id: "O9" }, ctx()), "not_found");
      await call("observation.dismiss", { id: "O2" }, ctx());
      obs = (await call("state", {}, ctx())).observations;
      assert.deepEqual(obs.open.map((o) => o.id), ["O1"]);
      assert.equal(obs.handled, 1);
      const saved = JSON.parse(fs.readFileSync(path.join(ws.work, "_dashboard", "observations.json"), "utf8"));
      assert.equal(saved.decided.O2.status, "dismissed");
      assert.match(fs.readFileSync(path.join(ws.work, "observations.md"), "utf8"), /O2 \| 2026-11-18/, "the agents' file is never changed");
      fs.rmSync(path.join(ws.work, "observations.md"));
    });

    test("[P-factory] factory.json is written, gaps show and Teach runs /teach, Publish refuses an item that is not ready", async () => {
      const fj = JSON.parse(fs.readFileSync(path.join(ws.work, "factory.json"), "utf8"));
      assert.equal(fj.taskFileCap, 6);
      assert.equal(fj.worktrees, "always");
      fs.writeFileSync(path.join(ws.work, "gaps.md"), "# Knowledge gaps\n\n- G1 | 2026-11-18 | fact | Portal | 41207 | May a refund exceed the total? | - | open\n- G2 | 2026-11-18 | term | - | - | What is a plan year? | CoverageYear | answered 2026-11-18: products/portal.md, Remembered\n");
      let st = await call("state", {}, ctx());
      assert.deepEqual(st.gaps.open.map((g) => g.id), ["G1"]);
      assert.equal(st.gaps.open[0].assumed, null);
      assert.equal(st.gaps.answered, 1);
      await rejects(call("gap.answer", { id: "G2", answer: "x" }, ctx()), "conflict", /already answered/);
      await rejects(call("gap.answer", { id: "G9", answer: "x" }, ctx()), "not_found");
      const titles = () => fake.bodiesFor(kind === "v1" ? "POST /session" : "POST /api/session").map((b) => b.title);
      const r = await call("gap.answer", { id: "G1", answer: "No, never\nmore than the order total." }, ctx());
      assert.equal(r.ok, true);
      await waitFor(() => titles().some((t) => t === "/teach G1 No, never more than the order total."), "/teach to run");
      st = await call("state", {}, ctx());
      assert.ok(st.gaps.open[0].sent, "the card shows the answer is on its way");
      await rejects(call("gap.answer", { id: "G1", answer: "again" }, ctx()), "conflict", /already being saved/);
      // /teach closes the line: the sent answer is forgotten.
      fs.writeFileSync(path.join(ws.work, "gaps.md"), "- G1 | 2026-11-18 | fact | Portal | 41207 | May a refund exceed the total? | - | answered 2026-11-18: products/portal.md, Business rules\n");
      st = await call("state", {}, ctx());
      assert.deepEqual(st.gaps.open, []);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ws.work, "_dashboard", "gaps.json"), "utf8")).sent, {});
      fs.rmSync(path.join(ws.work, "gaps.md"));
      await rejects(call("publish", { folder: "41207-fix-login-timeout" }, ctx()), "conflict", /not ready to publish/);
      await rejects(call("ui.image", { folder: "41207-fix-login-timeout", file: "after/home-1280.png" }, ctx()), "not_found");
      fs.mkdirSync(path.join(ws.work, "41207-fix-login-timeout", "ui", "after"), { recursive: true });
      fs.writeFileSync(path.join(ws.work, "41207-fix-login-timeout", "ui", "after", "home-1280.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const img = await call("ui.image", { folder: "41207-fix-login-timeout", file: "after/home-1280.png" }, ctx());
      assert.equal(img.dataUrl, "data:image/png;base64,iVBORw==");
      await rejects(call("ui.image", { folder: "41207-fix-login-timeout", file: "../x/home.png" }, ctx()), "not_found");
      fs.rmSync(path.join(ws.work, "41207-fix-login-timeout", "ui"), { recursive: true });
      // The example's one ready item (41610) is tried; its repo is not in the test workspace, so the push fails and says so.
      const pa = await call("publish.all", {}, ctx());
      assert.deepEqual(pa, { ok: false, published: [], failed: [{ folder: "41610-rate-limit-headers", message: "Repo folder gateway not found in the workspace." }] });
      assert.equal((await call("state", {}, ctx())).publish["41610-rate-limit-headers"].ready, true);
      // Build after: an item that changes the same files waits for the other one's PR text.
      const t7 = path.join(ws.work, "41207-fix-login-timeout", "tasks.md");
      const tasks7 = fs.readFileSync(t7, "utf8");
      fs.writeFileSync(t7, tasks7.replace("- Repo: `web-app`", "- Repo: `web-app`\n- Files:\n  - `src/renew.ts` (changed)"));
      fs.cpSync(path.join(ws.work, "41207-fix-login-timeout"), path.join(ws.work, "41208-copy-of-login"), { recursive: true });
      await call("refresh", {}, ctx());
      assert.ok(((await call("state", {}, ctx())).overlaps["41208-copy-of-login"] || []).some((o) => o.with === "41207-fix-login-timeout"), "the copy shares every file with 41207");
      await rejects(call("autopilot", { folder: "41208-copy-of-login", action: "start", after: "41208-copy-of-login" }, ctx()), "bad_request");
      const q = await call("autopilot", { folder: "41208-copy-of-login", action: "start", after: "41207-fix-login-timeout" }, ctx());
      assert.deepEqual(q, { ok: true, queued: true });
      const a8 = (await call("state", {}, ctx())).liveMode.live.autopilot["41208-copy-of-login"];
      assert.equal(a8.after, "41207-fix-login-timeout");
      assert.match(a8.message, /builds after 41207-fix-login-timeout/);
      await call("autopilot", { folder: "41208-copy-of-login", action: "stop" }, ctx());
      await call("autopilot", { folder: "41208-copy-of-login", action: "dismiss" }, ctx());
      fs.rmSync(path.join(ws.work, "41208-copy-of-login"), { recursive: true });
      fs.writeFileSync(t7, tasks7);
      await call("refresh", {}, ctx());
    });

    test("[P-ado] every numbered item was unlinked once; link and unlink write one line in workitem.md", async () => {
      let st = await call("state", {}, ctx());
      assert.deepEqual(st.adoLinks["41207-fix-login-timeout"], { linked: false, ado: null, was: "41207" }, "the one-time unlink");
      assert.ok(st.adoNotice && st.adoNotice.count >= 1);
      const wi = path.join(ws.work, "41207-fix-login-timeout", "workitem.md");
      assert.match(fs.readFileSync(wi, "utf8"), /^- ADO item: unlinked \(was 41207\)$/m);
      await call("item.link", { folder: "41207-fix-login-timeout", ado: "AB#41207" }, ctx());
      st = await call("state", {}, ctx());
      assert.deepEqual(st.adoLinks["41207-fix-login-timeout"], { linked: true, ado: "41207", was: null });
      await rejects(call("item.link", { folder: "41207-fix-login-timeout", ado: "abc" }, ctx()), "bad_request");
      await call("item.unlink", { folder: "41207-fix-login-timeout" }, ctx());
      assert.equal((await call("state", {}, ctx())).adoLinks["41207-fix-login-timeout"].was, "41207");
      await call("ado.notice.seen", {}, ctx());
      assert.equal((await call("state", {}, ctx())).adoNotice, null);
      assert.equal(JSON.parse(fs.readFileSync(path.join(ws.work, "_dashboard", "ado-links.json"), "utf8")).seen, true);
    });

    test("[P-secret] the 2.x password never shows up in results, events or logs", async () => {
      const everything = JSON.stringify([await call("state", {}, ctx()), await call("status", {}, ctx()), oc.status(), f.rec.events, f.rec.logs]);
      assert.equal(everything.includes(PASSWORD), false);
    });
  });
}

describe("opencode 2.x found through the CLI", { skip }, () => {
  test("[P-connect] opencode service start gives the URL; the password comes from service.json", async () => {
    const ws = makeWorkspace();
    const fake = await startFakeOpencode({ kind: "v2", password: PASSWORD });
    const cli = makeFakeCli({ version: "2.0.4", serviceUrl: fake.url, password: PASSWORD });
    try {
      await startConnector(configFor(ws.dir, { command: cli.cmd, startServer: true }));
      await waitFor(() => oc.status().details.opencode.connected, "opencode to connect", 30000);
      assert.equal(oc.status().details.opencode.kind, "v2");
      assert.ok(fake.count("GET /api/event") >= 1);
    } finally {
      await oc.stop();
      await fake.close();
      cli.remove();
      ws.remove();
    }
  });

  test("[P-connect] a service on another computer is refused", async () => {
    const ws = makeWorkspace();
    const cli = makeFakeCli({ version: "2.0.4", serviceUrl: "http://192.0.2.10:4096", password: PASSWORD });
    try {
      await startConnector(configFor(ws.dir, { command: cli.cmd }));
      await waitFor(() => /not on this computer/.test(oc.status().details.opencode.error || ""), "the refusal", 30000);
      assert.equal(oc.status().state, "ready", ".work still works without opencode");
      assert.equal(oc.status().details.opencode.connected, false);
      await rejects(call("run", { folder: "41207-fix-login-timeout", command: "/spec 41207" }), "unavailable", /not on this computer/);
    } finally {
      await oc.stop();
      cli.remove();
      ws.remove();
    }
  });
});

describe("settings and lifecycle", { skip }, () => {
  test("a URL that is not on this computer, or a missing .work, is reported in status", async () => {
    const ws = makeWorkspace();
    try {
      await startConnector(configFor(ws.dir, { url: "https://opencode.example.com" }));
      assert.equal(oc.status().state, "error");
      assert.match(oc.status().message, /must be on this computer/);
      await oc.stop();
      await startConnector(configFor(path.join(ws.dir, "missing")));
      assert.equal(oc.status().state, "error");
      assert.match(oc.status().message, /does not exist/);
      await rejects(call("status"), "unavailable", /does not exist/);
      await oc.stop();
      await startConnector({ ...configFor(ws.dir, { url: "http://127.0.0.1:9" }), powershell: "no-such-powershell-xyz" });
      // Since 1.6.0 the connector reads .work itself: a PowerShell setting that does not work no longer matters.
      assert.notEqual(oc.status().state, "error");
      assert.doesNotMatch(String(oc.status().message || ""), /PowerShell/);
    } finally {
      await oc.stop();
      ws.remove();
    }
  });

  test("[P-connect] without opencode, .work still reads and actions that need opencode say so", async () => {
    const ws = makeWorkspace();
    try {
      await startConnector(configFor(ws.dir, { url: "http://127.0.0.1:9" }));
      await waitFor(() => oc.status().details.opencode.error, "the connection error", 15000);
      const s = oc.status();
      assert.equal(s.state, "ready");
      assert.match(s.message, /opencode is not running at http:\/\/127\.0\.0\.1:9/);
      const st = await call("status");
      assert.equal(st.opencode.connected, false);
      assert.equal(st.items.length, numbered.length);
      await rejects(call("start", { id: "1", lane: "bug" }), "unavailable", /not running/);
    } finally {
      await oc.stop();
      ws.remove();
    }
  });

  test("hiddenRepos leaves folders out of state: a category with its repos, or one repo", { skip: !hasGit }, async () => {
    const ws = makeWorkspace({ repos: true });
    try {
      for (const r of ["Tools/workshop", "Tools/docket", "Platform/api"]) {
        const d = path.join(ws.dir, r);
        fs.mkdirSync(d, { recursive: true });
        execFileSync("git", ["-C", d, "init", "-q", "-b", "main"]);
      }
      await startConnector({ ...configFor(ws.dir, { url: "http://127.0.0.1:9" }), hiddenRepos: ["tools", "gateway"] });
      const st = await call("state");
      assert.deepEqual(st.repos.map((r) => r.folder), ["Platform/api"]);
      assert.deepEqual(st.repoCategories, ["Platform"]);
      await oc.stop();
      await startConnector({ ...configFor(ws.dir, { url: "http://127.0.0.1:9" }), hiddenRepos: ["Tools/docket"] });
      assert.deepEqual((await call("state")).repos.map((r) => r.folder).sort(), ["gateway", "Platform/api", "Tools/workshop"].sort());
    } finally {
      await oc.stop();
      ws.remove();
    }
  });

  test("[P-refresh] refresh and the watcher pick up .work changes; file.read reads only .work Markdown", async () => {
    const ws = makeWorkspace();
    try {
      const f = await startConnector(configFor(ws.dir, { url: "http://127.0.0.1:9" }));
      fs.writeFileSync(path.join(ws.work, "41455-audit-log-filter", "spec.md"), "# Spec\n\nStatus: APPROVED\n");
      const r = await call("refresh");
      assert.deepEqual(r, { ok: true, error: null });
      const item = (await call("status")).items.find((i) => i.id === "41455");
      assert.equal(item.next.command, "/spec 41455 plan", "approved spec: the plan is next (the item stays paused)");
      assert.equal(item.paused, true);
      fs.mkdirSync(path.join(ws.work, "60001-new-item"));
      fs.writeFileSync(path.join(ws.work, "60001-new-item", "workitem.md"), "# Work item 60001: New item\n\n- Type: Bug\n");
      await waitFor(async () => (await call("status")).items.some((i) => i.id === "60001"), "the watcher or poll to see the new folder", 30000);
      assert.ok(f.rec.events.filter((e) => e.event === "model").length >= 2);

      const plan = await call("file.read", { folder: "41207-fix-login-timeout", file: "plan.md" });
      assert.match(plan.text, /^# Plan: 41207/);
      await rejects(call("file.read", { folder: "..", file: "secret.md" }), "not_found");
      await rejects(call("file.read", { folder: "41207-fix-login-timeout", file: "../../x.md" }), "not_found");
      await rejects(call("file.read", { folder: "41207-fix-login-timeout", file: "notes.txt" }), "not_found");
      await rejects(call("file.read", { folder: "41207-fix-login-timeout", file: "missing.md" }), "not_found");
    } finally {
      await oc.stop();
      ws.remove();
    }
  });

  test("docs.doc reads the doc a docs folder names, only a Markdown file inside the workspace (flow cards v1)", async () => {
    const ws = makeWorkspace();
    try {
      await startConnector(configFor(ws.dir, { url: "http://127.0.0.1:9" }));
      const d = path.join(ws.work, "docs-gateway");
      fs.mkdirSync(d);
      fs.mkdirSync(path.join(ws.dir, "docs"), { recursive: true });
      fs.writeFileSync(path.join(ws.dir, "docs", "run.md"), "# Run the gateway\n");
      fs.writeFileSync(path.join(d, "sources.md"), "Doc: `docs/run.md`\n\n- claim: file\n");
      assert.deepEqual(await call("docs.doc", { folder: "docs-gateway" }), { folder: "docs-gateway", path: "docs/run.md", text: "# Run the gateway\n" });
      fs.writeFileSync(path.join(d, "sources.md"), "Doc: ../../etc/passwd.md\n");
      await rejects(call("docs.doc", { folder: "docs-gateway" }), "not_found");
      fs.writeFileSync(path.join(d, "sources.md"), "Doc: docs/run.sh\n");
      await rejects(call("docs.doc", { folder: "docs-gateway" }), "not_found");
      fs.writeFileSync(path.join(d, "sources.md"), "- claim: file\n");
      await rejects(call("docs.doc", { folder: "docs-gateway" }), "not_found");
      await rejects(call("docs.doc", { folder: "41207-fix-login-timeout" }), "bad_request");
    } finally {
      await oc.stop();
      ws.remove();
    }
  });

  test("stop ends the event stream and sends nothing more", async () => {
    const ws = makeWorkspace();
    const fake = await startFakeOpencode({ kind: "v1" });
    try {
      const f = await startConnector(configFor(ws.dir, { url: fake.url }));
      await waitFor(() => fake.state.streams.size === 1, "the event stream");
      await oc.stop();
      assert.equal(oc.status().state, "stopped");
      await waitFor(() => fake.state.streams.size === 0, "the stream to close", 5000);
      const n = f.rec.events.length;
      fs.writeFileSync(path.join(ws.work, "41207-fix-login-timeout", "notes.md"), "x\n");
      await new Promise((r) => setTimeout(r, 1500));
      assert.equal(f.rec.events.length, n);
      await rejects(call("status"), "unavailable");
    } finally {
      await oc.stop();
      await fake.close();
      ws.remove();
    }
  });

  test("a hand-edited sessions.json in another shape does not break the state", async () => {
    const ws = makeWorkspace();
    try {
      fs.mkdirSync(path.join(ws.work, "_dashboard"), { recursive: true });
      fs.writeFileSync(path.join(ws.work, "_dashboard", "sessions.json"), JSON.stringify({ "41207-fix-login-timeout": "ses_example" }));
      await startConnector(configFor(ws.dir, { url: "http://127.0.0.1:9" }));
      const s = await call("state");
      assert.deepEqual(s.liveMode.live.items, {});
    } finally {
      await oc.stop();
      ws.remove();
    }
  });
});

describe("remove", { skip }, () => {
  test("[P-remove] remove needs the item id typed, then deletes only that .work folder and its state", async () => {
    const ws = makeWorkspace({ repos: hasGit });
    const fake = await startFakeOpencode({ kind: "v1" });
    try {
      await startConnector(configFor(ws.dir, { url: fake.url }));
      await waitFor(() => oc.status().details.opencode.connected, "opencode");
      const r = await call("run", { folder: "41610-rate-limit-headers", command: "/pr 41610" });
      fake.send(idleEvent("v1", r.session));
      await rejects(call("remove", { folder: "41610-rate-limit-headers", confirm: "41611" }), "bad_request", /Type 41610 to confirm/);
      await rejects(call("remove", { folder: "_dashboard", confirm: "_dashboard" }), "not_found");
      await waitFor(async () => (await call("state")).liveMode.live.sessions[r.session]?.status === "idle", "idle");
      assert.deepEqual(await call("remove", { folder: "41610-rate-limit-headers", confirm: "41610" }), { ok: true, removed: "41610-rate-limit-headers" });
      assert.equal(fs.existsSync(path.join(ws.work, "41610-rate-limit-headers")), false);
      const links = JSON.parse(fs.readFileSync(path.join(ws.work, "_dashboard", "sessions.json"), "utf8"));
      assert.equal("41610-rate-limit-headers" in links, false);
      assert.equal((await call("status")).items.some((i) => i.id === "41610"), false);
      if (hasGit) assert.ok(fs.existsSync(path.join(ws.dir, "gateway", ".git")), "repos are left alone");
      const spike = await call("remove", { folder: "spike-cache-options", confirm: "spike-cache-options" });
      assert.equal(spike.removed, "spike-cache-options");
    } finally {
      await oc.stop();
      await fake.close();
      ws.remove();
    }
  });
});

describe("work.reset", { skip }, () => {
  test("[P-reset] work.reset needs its phrase, then removes every item folder and the item state, keeping settings and repos", async () => {
    const ws = makeWorkspace({ repos: hasGit });
    const fake = await startFakeOpencode({ kind: "v1" });
    try {
      await startConnector(configFor(ws.dir, { url: fake.url }));
      await waitFor(() => oc.status().details.opencode.connected, "opencode");
      const r = await call("run", { folder: "41610-rate-limit-headers", command: "/pr 41610" });
      fake.send(busyEvent("v1", r.session));
      await waitFor(async () => (await call("state")).liveMode.live.sessions[r.session]?.status === "busy", "busy");
      const dash = path.join(ws.work, "_dashboard");
      fs.writeFileSync(path.join(dash, "projects.json"), JSON.stringify({ projects: [], runs: {} }));
      fs.writeFileSync(path.join(dash, "observations.json"), JSON.stringify({ decided: { x: "dismissed" } }));
      fs.mkdirSync(path.join(ws.work, "_onboarding"), { recursive: true });
      fs.writeFileSync(path.join(ws.work, "_onboarding", "gateway.md"), "# gateway\n");
      const before = (await call("status")).items.length;
      assert.ok(before > 1, "the example has items");

      await rejects(call("work.reset", { confirm: "yes" }), "bad_request", /remove every work item/);
      assert.equal((await call("status")).items.length, before, "nothing removed without the phrase");

      const out = await call("work.reset", { confirm: "remove every work item" });
      assert.equal(out.stopped, 1, "the busy session was stopped first");
      assert.deepEqual(out.failed, []);
      assert.ok(out.removed.includes("41610-rate-limit-headers") && out.removed.includes("spike-cache-options"));
      const left = fs.readdirSync(ws.work).filter((n) => !n.startsWith("_") && !n.startsWith(".") && fs.statSync(path.join(ws.work, n)).isDirectory());
      assert.deepEqual(left, [], "no item folders left");
      assert.equal((await call("status")).items.length, 0);
      for (const f of ["sessions.json", "observations.json", "autopilot.json"]) {
        const p = path.join(dash, f);
        if (fs.existsSync(p)) assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(p, "utf8")).decided || {}), [], `${f} holds no items`);
      }
      assert.ok(fs.existsSync(path.join(dash, "projects.json")), "projects are kept");
      assert.equal(fs.existsSync(path.join(ws.work, "_onboarding")), false);
      if (hasGit) assert.ok(fs.existsSync(path.join(ws.dir, "gateway", ".git")), "repos are left alone");
    } finally {
      await oc.stop();
      await fake.close();
      ws.remove();
    }
  });
});

describe("push", { skip: skip || (!hasGit && "git is not installed") }, () => {
  let ws;
  const prFile = () => path.join(ws.work, "41610-rate-limit-headers", "pr.md");
  const setBranch = async (line) => {
    const text = fs.readFileSync(prFile(), "utf8").replace(/^Branch: .*$/m, line);
    fs.writeFileSync(prFile(), text);
    await call("refresh");
  };
  before(async () => {
    ws = makeWorkspace({ repos: true });
    await startConnector(configFor(ws.dir, { url: "http://127.0.0.1:9" }));
  });
  after(async () => {
    await oc.stop();
    ws.remove();
  });

  test("[P-push] pushes only the pr.md branch, with -u, to origin", async () => {
    const r = await call("push", { folder: "41610-rate-limit-headers", repo: "gateway" });
    assert.deepEqual(r, { ok: true, message: "Pushed dev/bug/41610-rate-limit-headers in gateway." });
    assert.deepEqual(ws.branchesAt(), ["dev/bug/41610-rate-limit-headers"]);
  });

  test("[P-push] never pushes main, master, develop, dev or the PR's target branch", async () => {
    for (const b of ["main", "master", "develop", "dev", "Main"]) {
      await setBranch(`Branch: \`${b}\` -> \`release\``);
      await rejects(call("push", { folder: "41610-rate-limit-headers", repo: "gateway" }), "bad_request", /does not push/);
    }
    await setBranch("Branch: `release` -> `release`");
    await rejects(call("push", { folder: "41610-rate-limit-headers", repo: "gateway" }), "bad_request", /does not push release/);
    assert.deepEqual(ws.branchesAt(), ["dev/bug/41610-rate-limit-headers"]);
  });

  test("[P-push] refuses odd branch names and repo folders outside the workspace", async () => {
    for (const b of ["-f", "a..b", "x;rm"]) {
      await setBranch(`Branch: \`${b}\` -> \`main\``);
      await rejects(call("push", { folder: "41610-rate-limit-headers", repo: "gateway" }), "bad_request");
    }
    await setBranch("Branch: `dev/bug/41610-rate-limit-headers` -> `main`");
    await rejects(call("push", { folder: "41610-rate-limit-headers", repo: "../gateway" }), "not_found", /no section/);
    await rejects(call("push", { folder: "41610-rate-limit-headers", repo: "web-app" }), "not_found", /no section/);
    await rejects(call("push", { folder: "41207-fix-login-timeout", repo: "auth-lib" }), "not_found", /no section/);
  });

  test("[P-push] never force pushes: a diverged remote branch fails with git's message", async () => {
    const gw = path.join(ws.dir, "gateway");
    const { spawnSync } = await import("node:child_process");
    const g = (...a) => spawnSync("git", a, { cwd: gw, encoding: "utf8" });
    g("commit", "-q", "--amend", "-m", "rewritten");
    await rejects(call("push", { folder: "41610-rate-limit-headers", repo: "gateway" }), "unavailable", /Push failed for gateway/);
  });
});

// 1.28.0 (Workshop project doc claude/publish-review-v1-plan.md): Send back from the code review starts autopilot with
// /revise first; the build goes round again and comes back to Publish as the next revision.
describe("code review at Publish: Send back", { skip: !hasGit }, () => {
  let ws, fake;
  const FOLDER = "41610-rate-limit-headers";
  const titles = () => fake.bodiesFor("POST /session").map((b) => b.title);
  const live = async () => (await call("state")).liveMode.live;
  const finish = async (sid) => {
    fake.send(busyEvent("v1", sid));
    await waitFor(async () => (await live()).sessions[sid]?.status === "busy", "the session to be busy");
    fake.send(idleEvent("v1", sid));
    await waitFor(async () => (await live()).sessions[sid]?.status === "idle", "the session to go idle");
  };
  const sessionFor = async (title) => {
    await waitFor(() => titles().includes(title), `${title} to run`);
    await waitFor(async () => !!(await live()).items[FOLDER]?.current, "the session to be linked");
    return (await live()).items[FOLDER].current;
  };
  const feedback = (s, comments) => ({ workItemId: "41610", repo: "gateway", revision: s.revision, headSha: s.headSha, verdict: "request_changes", comments });
  before(async () => {
    ws = makeWorkspace({ repos: true });
    fake = await startFakeOpencode({ kind: "v1" });
    await startConnector(configFor(ws.dir, { url: fake.url }));
    await waitFor(() => oc.status().details.opencode.connected, "opencode to connect");
  });
  after(async () => {
    await oc.stop();
    await fake.close();
    ws.remove();
  });

  test("the session carries Tandem's findings and the files in reading order; Publish shows the change size", async () => {
    const s = await call("review.session", { id: "41610", repo: "gateway" });
    assert.deepEqual(s.files.map((f) => f.path), ["headers.txt"]);
    assert.equal(s.files[0].folded, false);
    assert.deepEqual(s.notes.map((n) => [n.path, n.line, n.severity, n.state]), [["src/RateLimit/HeaderWriter.cs", 18, "should_fix", "open"], ["tests/RateLimitTests.cs", 40, "nit", "open"]]);
    await waitFor(async () => (await call("state")).publish[FOLDER].diff[0].files === 1, "the change size to be counted");
    assert.deepEqual((await call("state")).publish[FOLDER].diff, [{ repo: "gateway", files: 1, additions: 1, deletions: 0 }]);
  });

  test("Send back runs /revise, Publish waits, and the build comes back as revision 2 with Tandem's answers", async () => {
    let s = await call("review.session", { id: "41610", repo: "gateway" });
    const r = await call("review.submit", { id: "41610", repo: "gateway", feedback: feedback(s, [{ id: "c1", path: "headers.txt", side: "new", startLine: 1, endLine: 1, quotedCode: "x", type: "question", body: "Why x?", rule: true }]) });
    assert.equal(r.status, "revising");
    const dir = path.join(ws.work, FOLDER, "code-review", "gateway");
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "rev-1.json"), "utf8")).comments[0].rule, true, "Make it a rule is kept for /revise");
    const sid = await sessionFor("41610: /revise 41610 auto");
    let st = await call("state");
    assert.equal(st.reviews[FOLDER].gateway.status, "revising");
    assert.equal(st.reviews[FOLDER].gateway.sentBack, 1);
    assert.equal(st.publish[FOLDER].revising, true);
    await rejects(call("publish", { folder: FOLDER }), "conflict", /working on the comments/);
    assert.equal(st.reviews[FOLDER].gateway.run.status, "running");
    // What /revise does: answers, revise.md, and pr.md to history so /pr writes it again.
    fs.writeFileSync(path.join(dir, "rev-1-response.json"), JSON.stringify([{ commentId: "c1", status: "answered", note: "The limiter sets it." }]));
    fs.writeFileSync(path.join(ws.work, FOLDER, "revise.md"), "# Revise: 41610 revision 1\n\n- Status: READY\n");
    const pr = fs.readFileSync(path.join(ws.work, FOLDER, "pr.md"), "utf8");
    fs.mkdirSync(path.join(ws.work, FOLDER, "history"), { recursive: true });
    fs.renameSync(path.join(ws.work, FOLDER, "pr.md"), path.join(ws.work, FOLDER, "history", "pr-2026-11-19-1.md"));
    s = await call("review.session", { id: "41610", repo: "gateway" }); // pr.md gone: repos.md's branch is used
    assert.equal(s.branch, "dev/bug/41610-rate-limit-headers");
    await finish(sid);
    const sid2 = await waitFor(async () => titles().includes("41610: /pr 41610") && (await live()).items[FOLDER].current !== sid, "/pr to run next").then(async () => (await live()).items[FOLDER].current);
    fs.writeFileSync(path.join(ws.work, FOLDER, "pr.md"), pr);
    await finish(sid2);
    await waitFor(async () => (await call("state")).reviews[FOLDER].gateway.status === "awaiting_review", "the next revision");
    st = await call("state");
    assert.equal(st.reviews[FOLDER].gateway.revision, 2);
    assert.equal(st.liveMode.live.autopilot[FOLDER].status, "done");
    s = await call("review.session", { id: "41610", repo: "gateway" });
    assert.deepEqual(s.previousResponses, [{ commentId: "c1", status: "answered", note: "The limiter sets it." }]);
  });

  test("a held Send back waits for you with revise.md's Needs you line; review.revise starts it again", async () => {
    const s = await call("review.session", { id: "41610", repo: "gateway" });
    const prev = (await live()).items[FOLDER].current;
    const before = titles().filter((t) => t === "41610: /revise 41610 auto").length;
    await call("review.submit", { id: "41610", repo: "gateway", feedback: feedback(s, [{ id: "c2", path: "headers.txt", side: "new", startLine: 1, endLine: 1, quotedCode: "x", type: "must_fix", body: "Use the new limiter package" }]) });
    await waitFor(() => titles().filter((t) => t === "41610: /revise 41610 auto").length === before + 1, "/revise to run again");
    // The title lands before the folder is linked to the new session: wait for the link, or finish() would end the
    // last /pr session instead and autopilot would never wait (failed now and then on the macOS runner).
    const sid = await waitFor(async () => { const cur = (await live()).items[FOLDER]?.current; return cur && cur !== prev ? cur : null; }, "the new /revise session to be linked");
    fs.writeFileSync(path.join(ws.work, FOLDER, "revise.md"), "# Revise: 41610 revision 2\n\n- Status: HOLD\n\n## Needs you\n\n- gateway/c2: it needs a new package.\n");
    await finish(sid);
    await waitFor(async () => (await live()).autopilot[FOLDER].status === "waiting", "autopilot to wait");
    const a = (await live()).autopilot[FOLDER];
    assert.match(a.message, /^Needs you: gateway\/c2: it needs a new package\./);
    assert.equal((await call("state")).reviews[FOLDER].gateway.run.status, "failed");
    const n = titles().length;
    await call("review.revise", { id: "41610" });
    await waitFor(() => titles().length > n && titles().at(-1) === "41610: /revise 41610 auto", "/revise to start again");
    await rejects(call("review.revise", { id: "41610" }), "conflict", /already working/);
    await call("autopilot", { folder: FOLDER, action: "stop" });
  });
});

// 1.28.0 (Workshop project doc claude/build-self-check-v1-plan.md): Try it runs Tandem's Start-UiApp.ps1 through
// opencode's shell, then shows the build's app once app.json names an address that answers.
describe("Try it: the build's app", { skip: !hasGit }, () => {
  let ws, fake, app;
  const FOLDER = "41610-rate-limit-headers";
  before(async () => {
    ws = makeWorkspace({ repos: true });
    fake = await startFakeOpencode({ kind: "v1" });
    await startConnector(configFor(ws.dir, { url: fake.url }));
    await waitFor(() => oc.status().details.opencode.connected, "opencode to connect");
    const http = await import("node:http");
    app = http.createServer((q, s) => s.end("hi")).listen(0, "127.0.0.1");
    await new Promise((r) => app.once("listening", r));
  });
  after(async () => {
    app.close();
    await oc.stop();
    await fake.close();
    ws.remove();
  });

  test("preview.open runs Start-UiApp.ps1 in opencode, then the app's address shows; preview.stop runs Stop-UiApp.ps1", async () => {
    const r = await call("preview.open", { folder: FOLDER });
    assert.equal(r.status, "starting");
    const shells = () => fake.state.bodies.filter((b) => /\/shell$/.test(b.route)).map((b) => b.body.command);
    await waitFor(() => shells().length === 1, "the shell command");
    const cmd = shells()[0];
    assert.match(cmd, /-File "[^"]*eng-agents[\\/]scripts[\\/]ui[\\/]Start-UiApp\.ps1"/);
    assert.match(cmd, new RegExp(`-WorkFolder "[^"]*${FOLDER}" -Repo "[^"]*gateway" -Guide "[^"]*gateway[\\\\/]AGENTS\\.md"`));
    assert.equal((await call("state")).previews[FOLDER].status, "starting");
    // What Start-UiApp.ps1 writes once the app answers.
    const url = `http://127.0.0.1:${app.address().port}`;
    fs.mkdirSync(path.join(ws.work, FOLDER, "ui"), { recursive: true });
    fs.writeFileSync(path.join(ws.work, FOLDER, "ui", "app.json"), JSON.stringify({ version: 1, pid: process.pid, url, ours: true, started: new Date().toISOString() }));
    await waitFor(async () => (await call("state")).previews[FOLDER].status === "running", "the app to show as running");
    assert.equal((await call("state")).previews[FOLDER].url, url);
    assert.deepEqual(await call("preview.open", { folder: FOLDER }), { ok: true, status: "running", url }, "a running app is reused");
    assert.equal(shells().length, 1);
    await call("preview.stop", { folder: FOLDER });
    await waitFor(() => shells().length === 2, "the stop command");
    assert.match(shells()[1], /Stop-UiApp\.ps1" -WorkFolder "[^"]*41610-rate-limit-headers"/);
    await rejects(call("preview.open", { folder: "nope" }), "not_found");
    fs.rmSync(path.join(ws.work, FOLDER, "ui"), { recursive: true });
  });
});

// 1.28.0 (Workshop project doc claude/after-publish-v1-plan.md): after Publish, Workshop's agent hands each PR's state
// to published.record, which starts /pr-fix when CI fails, shows Push fix when Tandem fixed it, and finishes on merge.
describe("after Publish", { skip: !hasGit }, () => {
  let ws, fake;
  const FOLDER = "41610-rate-limit-headers";
  const titles = () => fake.bodiesFor("POST /session").map((b) => b.title);
  const live = async () => (await call("state")).liveMode.live;
  const finish = async (sid) => {
    fake.send(busyEvent("v1", sid));
    await waitFor(async () => (await live()).sessions[sid]?.status === "busy", "the session to be busy");
    fake.send(idleEvent("v1", sid));
    await waitFor(async () => (await live()).sessions[sid]?.status === "idle", "the session to go idle");
  };
  const watch = async () => (await call("state")).publish[FOLDER].published.repos[0].watch;
  const status = (over = {}) => ({ found: true, host: "github", id: 12, url: "https://github.com/acme/gateway/pull/12", title: "Headers", status: "active", merged: false, abandoned: false, conflict: false, head: "aaa111", review: "waiting",
    ci: { state: "failed", baseFailing: false, checks: [{ name: "test", state: "failed", url: "https://github.com/acme/gateway/runs/1", log: "## test\nHeaderTests failed" }] },
    threads: [{ id: "gh-31", path: "headers.txt", line: 1, author: "sam", text: "Use the constant", resolved: false }], ...over });
  before(async () => {
    ws = makeWorkspace({ repos: true });
    fake = await startFakeOpencode({ kind: "v1" });
    await startConnector(configFor(ws.dir, { url: fake.url }));
    await waitFor(() => oc.status().details.opencode.connected, "opencode to connect");
  });
  after(async () => {
    await oc.stop();
    await fake.close();
    ws.remove();
  });

  test("watch, CI failed: ci/failure-1.md and /pr-fix; FIXED: Push fix; pushed and green: clear; merged: done and /retro", async () => {
    assert.deepEqual((await call("published.watch")).items, [], "nothing published yet");
    await call("publish", { folder: FOLDER });
    execFileSync("git", ["-C", path.join(ws.dir, "gateway"), "remote", "set-url", "origin", "https://github.com/acme/gateway.git"]);
    await call("refresh");
    const w = (await call("published.watch")).items;
    assert.deepEqual(w, [{ folder: FOLDER, id: "41610", repos: [{ repo: "gateway", branch: "dev/bug/41610-rate-limit-headers", target: "main", remote: "https://github.com/acme/gateway", host: "github", logs: true }] }]);
    const r = await call("published.record", { folder: FOLDER, repo: "gateway", status: status() });
    assert.equal(r.started, "ci");
    const file = path.join(ws.work, FOLDER, "ci", "failure-1.md");
    assert.match(fs.readFileSync(file, "utf8"), /^# CI failure: gateway PR 12\n\n- Item: 41610\n- Repo: gateway\n- Branch: dev\/bug\/41610-rate-limit-headers\n- Base: main\n- PR: https:\/\/github\.com\/acme\/gateway\/pull\/12\n- Commit: aaa111\n[\s\S]*## test\n\n- Link: https:\/\/github\.com\/acme\/gateway\/runs\/1\n\n```text\n## test\nHeaderTests failed\n```/);
    await waitFor(() => titles().includes("41610: /pr-fix 41610 ci auto"), "/pr-fix to run");
    let wt = await watch();
    assert.deepEqual([wt.ci, wt.review, wt.comments, wt.fix.state, wt.fixRounds], ["failed", "waiting", 1, "working", 1]);
    assert.deepEqual((await call("review.session", { id: "41610", repo: "gateway" })).threads.map((t) => t.id), ["gh-31"], "teammates' comments in the code review");
    // The same failure again while Tandem works: nothing new starts.
    assert.equal((await call("published.record", { folder: FOLDER, repo: "gateway", status: status() })).started, undefined);
    fs.appendFileSync(file, "- Result: FIXED bbb222 the header test read the old constant\n");
    await finish((await live()).items[FOLDER].current);
    await waitFor(async () => (await watch()).fix.state === "ready", "Push fix");
    assert.equal((await watch()).fix.text, "bbb222 the header test read the old constant");
    // You pushed it: the head moves, CI runs, then passes.
    await call("published.record", { folder: FOLDER, repo: "gateway", status: status({ head: "bbb222", ci: { state: "running", checks: [], baseFailing: false } }) });
    assert.equal((await watch()).fix, null);
    // A failure the base branch has too is not this change: no fix.
    const r2 = await call("published.record", { folder: FOLDER, repo: "gateway", status: status({ head: "bbb222", ci: { state: "failed", baseFailing: true, checks: [{ name: "test", state: "failed" }] } }) });
    assert.equal(r2.started, undefined);
    assert.equal((await watch()).fix.state, "not-ours");
    // Merged: done, worktrees gone, /retro auto.
    const r3 = await call("published.record", { folder: FOLDER, repo: "gateway", status: status({ status: "completed", merged: true, head: "bbb222", ci: { state: "none", checks: [], baseFailing: false } }) });
    assert.equal(r3.merged, true);
    await waitFor(() => titles().includes("41610: /retro 41610 auto"), "/retro to run");
    assert.ok((await call("state")).publish[FOLDER].published.merged);
    assert.deepEqual((await call("published.watch")).items, [], "a merged item is not watched");
    wt = await watch();
    assert.equal(wt.merged, true);
    await rejects(call("published.record", { folder: "41207-fix-login-timeout", repo: "x", status: status() }), "not_found");
  });
});

describe("merge without a PR (1.29.0)", { skip: !hasGit }, () => {
  let ws, fake;
  const FOLDER = "41610-rate-limit-headers";
  const BRANCH = "dev/bug/41610-rate-limit-headers";
  const titles = () => fake.bodiesFor("POST /session").map((b) => b.title);
  const live = async () => (await call("state")).liveMode.live;
  const gw = () => path.join(ws.dir, "gateway");
  const g = (...a) => execFileSync("git", ["-C", gw(), ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  before(async () => {
    ws = makeWorkspace({ repos: true });
    g("push", "-q", "origin", "main");
    fake = await startFakeOpencode({ kind: "v1" });
    await startConnector({ ...configFor(ws.dir, { url: fake.url }), factory: { publish: "merge" } });
    await waitFor(() => oc.status().details.opencode.connected, "opencode to connect");
  });
  after(async () => {
    await oc.stop();
    await fake.close();
    ws.remove();
  });

  test("a conflict pushes nothing and starts /pr-fix conflict; once it is fixed, Publish merges into main and the item is done", async () => {
    assert.equal((await call("state")).publish[FOLDER].mode, "merge");
    // main moved on origin with a change to the same file the branch added.
    g("checkout", "-q", "main");
    fs.writeFileSync(path.join(gw(), "headers.txt"), "y from main\n");
    g("add", ".");
    g("commit", "-q", "-m", "headers on main");
    g("push", "-q", "origin", "main");
    g("reset", "-q", "--hard", "HEAD~1");
    const tip = execFileSync("git", ["-C", ws.origin, "rev-parse", "main"], { encoding: "utf8" }).trim();
    await rejects(call("publish", { folder: FOLDER }), "conflict", /gateway conflicts with main \(headers\.txt\)\. Nothing was pushed\. Tandem is merging main into the branch/);
    assert.equal(execFileSync("git", ["-C", ws.origin, "rev-parse", "main"], { encoding: "utf8" }).trim(), tip);
    assert.ok(!ws.branchesAt().includes(BRANCH), "the branch is never pushed");
    const file = path.join(ws.work, FOLDER, "ci", "conflict-1.md");
    assert.match(fs.readFileSync(file, "utf8"), /^# Conflict: gateway into main \(merge without a PR\)\n\n- Item: 41610\n- Repo: gateway\n- Branch: dev\/bug\/41610-rate-limit-headers\n- Base: main\n- PR: none[\s\S]*- `headers\.txt`/);
    await waitFor(() => titles().includes("41610: /pr-fix 41610 conflict auto"), "/pr-fix to run");
    assert.equal((await call("state")).publish[FOLDER].mergeFix.state, "working");
    await rejects(call("publish", { folder: FOLDER }), "conflict", /Tandem is merging main into gateway's branch/);
    // Tandem merges main into the branch (as /pr-fix would) and writes its Result.
    g("checkout", "-q", BRANCH);
    try { g("merge", "-q", "--no-edit", "origin/main"); } catch {}
    fs.writeFileSync(path.join(gw(), "headers.txt"), "x\ny from main\n");
    g("add", ".");
    g("commit", "-q", "--no-edit");
    g("checkout", "-q", "main");
    fs.appendFileSync(file, "- Result: FIXED abc1234 merged main\n");
    const sid = (await live()).items[FOLDER].current;
    fake.send(busyEvent("v1", sid));
    await waitFor(async () => (await live()).sessions[sid]?.status === "busy", "busy");
    fake.send(idleEvent("v1", sid));
    await waitFor(async () => (await call("state")).publish[FOLDER].mergeFix?.state === "ready", "the fix to be ready");
    const r = await call("publish", { folder: FOLDER });
    assert.deepEqual([r.mode, r.merged, r.repos[0].repo, r.repos[0].pr], ["merge", true, "gateway", null]);
    assert.match(execFileSync("git", ["-C", ws.origin, "log", "-1", "--format=%s", "main"], { encoding: "utf8" }), /^Merge dev\/bug\/41610-rate-limit-headers: /);
    const pub = (await call("state")).publish[FOLDER];
    assert.deepEqual([pub.published.mode, !!pub.published.merged, pub.mergeFix], ["merge", true, null]);
    await waitFor(() => titles().includes("41610: /retro 41610 auto"), "/retro to run");
    assert.deepEqual((await call("published.watch")).items, [], "nothing to watch: there is no PR");
  });
});
