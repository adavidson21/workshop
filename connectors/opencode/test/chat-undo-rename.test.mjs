// Tests for undo from one of your messages and a rename that reaches opencode (connector 1.39.0). Fork, reasoning
// effort and /status left in 1.43.0. Stand-in opencode API, synthetic data.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renameChat, resetChats, startChat, undoChat } from "../lib/chat.mjs";
import { oc, permissions, questions, sessions, upsertSession } from "../lib/opencode-state.mjs";
import { configure } from "../lib/context.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workshop-chatfork-"));
const file = path.join(dir, "chats.json");
after(() => fs.rmSync(dir, { recursive: true, force: true }));
configure({ config: { workspace: dir }, env: () => undefined, log: { info() {}, warn() {} } });
const on = {};
let calls;
const TURNS = [
  { id: "msg_1", role: "user", text: "one" }, { id: "msg_2", role: "assistant", text: "a" },
  { id: "msg_3", role: "user", text: "two" }, { id: "msg_4", role: "assistant", text: "b" },
];
beforeEach(() => {
  try { fs.rmSync(file); } catch { /* none */ }
  resetChats(file, path.join(dir, "hub"));
  sessions.clear(); permissions.clear(); questions.clear();
  calls = [];
  oc.connected = true;
  oc.kind = "v1";
  oc.agents = new Set(["build", "plan"]);
  oc.api = {
    async createSession(title) { return { id: "ses_1", title }; },
    async promptRich(id, o) { calls.push(["prompt", id, o]); },
    async richMessages() { return TURNS; },
    async sessionInfo(id) { return { id, title: "x", parent: null, revert: null }; },
    async revert(id, m) { calls.push(["revert", id, m]); },
    async setTitle(id, t) { calls.push(["title", id, t]); return true; },
  };
});
const rejects = (p, code, re) => assert.rejects(p, (e) => e.code === code && (!re || re.test(e.message)));
const idle = () => upsertSession("ses_1", { status: "idle" });

test("undo from one of your messages reverts it and everything after it, and gives its text back", async () => {
  await startChat({ text: "one" }, { config: on });
  idle();
  assert.deepEqual(await undoChat({ session: "ses_1", message: "msg_1" }, { config: on }), { ok: true, text: "one" });
  assert.deepEqual(calls.at(-1), ["revert", "ses_1", "msg_1"]);
  await rejects(undoChat({ session: "ses_1", message: "msg_2" }, { config: on }), "not_found", /not in this chat/);
});

test("a rename reaches opencode too", async () => {
  await startChat({ text: "hi" }, { config: on });
  renameChat({ session: "ses_1", title: "Sample api" }, { config: on });
  assert.deepEqual(calls.at(-1), ["title", "ses_1", "Sample api"]);
  assert.equal(sessions.get("ses_1").title, "Sample api");
});
