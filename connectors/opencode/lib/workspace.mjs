// opencode connector: the workspace actions Dispatch needs to be used on its own, without Tasks or a
// terminal. Start a described (local) work item, start a spike, review a teammate's PR, add a repo,
// write a repo's guide, and say whether ADO is set up.
//
// Local work items match eng-agents core/scripts/work/New-LocalWorkItem.ps1: the folder is
// .work/L<number>-<short-name>/ and workitem.md has the same shape. Keep the two in step.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { commandError, httpError, log, opt, REPO_DEPTH, repoFolder, workRoot } from "./context.mjs";
import { model, refresh } from "./model.mjs";
import { currentSession, folderForToken, linkFrom } from "./links.mjs";
import { oc, permissions, questions, sessions, upsertSession } from "./opencode-state.mjs";
import { broadcastLive } from "./live.mjs";
import { guardFit, needOpencode, runCommand } from "./actions.mjs";
import { INBOX, assignRun, checkProject, instructionsBlock } from "./projects.mjs";
import { freeName } from "./names.mjs";

// ------------------------------------------------------------------ local work items

const STOP = new Set(["a", "an", "the", "to", "of", "for", "and", "or", "in", "on", "at", "with", "is", "be", "when", "from", "by"]);

/** The folder short name from a title, as ConvertTo-Slug in the eng-agents scripts makes it. */
export function slugOf(title) {
  const words = String(title || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));
  let slug = words.slice(0, 5).join("-");
  if (slug.length > 40) slug = slug.slice(0, 40).replace(/-+$/, "");
  return slug || "item";
}

/** The next local id number: one more than .work/.local-ids or any L<number>- folder. */
export function nextLocalNumber(root) {
  let max = 0;
  try {
    const t = fs.readFileSync(path.join(root, ".local-ids"), "utf8").trim();
    if (/^\d+$/.test(t)) max = Number(t);
  } catch {}
  for (const name of fs.readdirSync(root)) {
    const m = /^L(\d+)-/.exec(name);
    if (m && Number(m[1]) > max) max = Number(m[1]);
  }
  return max + 1;
}

/** workitem.md for a local item. Same shape as New-LocalWorkItem.ps1 writes. */
export function localWorkItemText({ id, title, type, description, repro, date, extra }) {
  const desc = String(description || "").trim() || "<describe the work here>";
  const steps = type === "Bug" ? String(repro || "").trim() || "See the description" : "Not a bug";
  return `# Work item ${id}: ${title}

- Type: ${type}
- Source: Local (no tracker item)
- Created: ${date}

## Description

${desc}

## Acceptance criteria

None provided

## Repro steps (bugs only)

${steps}

## Extra context from the engineer

${String(extra || "").trim() || "None"}
`;
}

/** Create .work/L<n>-<slug>/workitem.md. Returns {id, folder}. */
export function createLocalItem({ title, description, repro, lane, extra }, root = workRoot) {
  const t = String(title || "").replace(/[\r\n]+/g, " ").trim();
  if (!t) throw httpError(400, "Give the work a title.");
  if (t.length > 200) throw httpError(400, "Keep the title under 200 characters.");
  fs.mkdirSync(root, { recursive: true });
  const n = nextLocalNumber(root);
  const id = `L${n}`;
  const folder = `${id}-${slugOf(t)}`;
  fs.writeFileSync(path.join(root, ".local-ids"), `${n}\n`);
  fs.mkdirSync(path.join(root, folder));
  const date = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(root, folder, "workitem.md"), localWorkItemText({ id, title: t, type: lane === "bug" ? "Bug" : "Feature", description, repro, date, extra }));
  return { id, folder };
}

/**
 * Describe-it start: create the local item, then run /start L<n> <lane> in a new session. With a project,
 * the run is put in it and the project's instructions go in workitem.md (lib/projects.mjs).
 */
export async function startLocal({ title, description, repro, lane, project }) {
  needOpencode();
  if (lane !== "feature" && lane !== "bug" && lane !== "quick") throw httpError(400, 'Lane must be "feature", "bug" or "quick".');
  if (oc.commands.size && !oc.commands.has("start")) throw httpError(400, "opencode has no /start command. Run the Tandem install command again, then restart opencode.");
  const pid = checkProject(project);
  const { id, folder } = createLocalItem({ title, description, repro, lane, extra: pid ? instructionsBlock(pid) : null });
  if (pid) assignRun({ folder, project: pid });
  await refresh();
  if (!model || !(model.items || []).some((i) => i.folder === folder)) throw httpError(500, `Created .work/${folder}, but could not read it back. Refresh the page and click its Start step.`);
  const r = await runCommand({ folder, command: `/start ${id} ${lane}` }, { fresh: true });
  log(`local item ${id} (${folder}) started`);
  return { id, folder, session: r.session, project: pid || INBOX };
}

// ------------------------------------------------------------------ sessions with no work item

// Spikes and repo guides run in their own session, not tied to a work item. They are kept here so
// Dispatch can show them (and their questions and replies) until the person dismisses them.
export const loose = new Map(); // sid -> { command, at }
const LOOSE_KEEP_MS = 24 * 3600e3;
export function resetWorkspace() {
  loose.clear();
}
export function looseData() {
  const out = [];
  for (const [sid, e] of loose) {
    if (Date.now() - e.at > LOOSE_KEEP_MS) {
      loose.delete(sid);
      continue;
    }
    out.push({ session: sid, command: e.command, at: e.at });
  }
  return out;
}
export function dismissLoose({ session }) {
  loose.delete(session);
  broadcastLive();
  return { ok: true };
}

// 1.36.0: the board's runs (triage, shape, scope, slice, refine, handoff, spikes, docs, PR reviews, the hub, 1:1s)
// get what autopilot's steps got in 1.33.0 and 1.34.0. Before a Tandem command starts, its prompt is checked against
// the model's context window (guardFit). A model or connection error runs it again once, a minute later, in the same
// session, so the card stays linked. A run with no word from the model for the stall time (autopilot.stallMinutes) is
// stopped and handled the same way. A run waiting on your answer is never a stall.
export const looseTiming = { retryMs: 60e3, retries: 1 };
const LOOSE_NO_RETRY = /^Stopped\.?$|has no \/|not found|context window|Not a command/i;
const looseStallMs = () => Math.max(5, (opt && opt.autoStallMinutes) || 30) * 60e3;
const clockAt = (ms) => new Date(Date.now() + ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Sends a loose run's request: its command, or its plain prompt. Resolves an error text, or null. */
async function sendLoose(sid, e) {
  try {
    if (e.prompt != null) {
      await oc.api.prompt(sid, e.prompt, e.agent, opt && opt.runModel);
      return null;
    }
    const err = await oc.api.runCommand(sid, e.name, e.args, opt && opt.runModel);
    return err ? commandError(e.name, err) : null;
  } catch (x) {
    return `${e.label}: ${x.message}`;
  }
}

/** A loose run failed (`why`): once more a minute later when the model or connection failed, else show the error. */
export function looseFailed(sid, why) {
  const e = loose.get(sid);
  const text = String(why || "The run failed").trim();
  const reason = text.replace(/^\/[\w-]+ failed:\s*/, "").replace(/^.*?stopped:\s*/, "");
  if (e && !e.retryAt && (e.tries || 0) < looseTiming.retries && !LOOSE_NO_RETRY.test(reason)) {
    e.tries = (e.tries || 0) + 1;
    const at = (e.retryAt = Date.now() + looseTiming.retryMs);
    upsertSession(sid, { status: "idle", activity: null, error: `${text}. Trying again at ${clockAt(looseTiming.retryMs)}.` });
    broadcastLive();
    log(`${e.label} in ${sid}: ${text}; trying again`);
    setTimeout(() => {
      const now = loose.get(sid);
      if (!now || now.retryAt !== at) return;
      now.retryAt = null;
      now.at = Date.now();
      upsertSession(sid, { status: "busy", busySince: Date.now(), activity: `Trying ${e.label} again`, error: null });
      broadcastLive();
      sendLoose(sid, now).then((err) => { if (err) looseFailed(sid, err); });
    }, looseTiming.retryMs);
    return;
  }
  const tried = e && e.tries ? ` It failed ${e.tries + 1} times.` : "";
  upsertSession(sid, { status: "idle", activity: null, error: `${text}.${tried} If the model server is down or busy, check it (workshop doctor), then run it again.` });
  broadcastLive();
}

/** The loose runs' watchdog, every 30 seconds (index.mjs): a run with no word from the model for the stall time. */
export function looseWatch(now = Date.now()) {
  if (!oc.connected) return;
  for (const [sid, e] of loose) {
    if (e.retryAt) continue;
    const s = sessions.get(sid);
    if (!s || s.status === "idle") continue;
    if ([...permissions.values(), ...questions.values()].some((p) => p.sessionID === sid)) continue; // waits on you
    const last = Math.max(s.seenAt || 0, e.at || 0);
    if (last && now - last >= looseStallMs()) {
      if (oc.api && oc.api.abort) oc.api.abort(sid).catch(() => {});
      looseFailed(sid, `${e.label}: no word from the model for ${Math.round(looseStallMs() / 60e3)} minutes`);
    }
  }
}

/** Runs /<name> <args> in a new session, listed in `others` until dismissed. Resolves {session}. */
export async function runLoose(name, args, find) {
  needOpencode();
  if (oc.commands.size && !oc.commands.has(name)) throw httpError(400, `opencode has no /${name} command. Run the Tandem install command again, then restart opencode.`);
  await guardFit(name);
  const command = `/${name} ${args}`.trim();
  const created = await oc.api.createSession(command.slice(0, 120));
  const sid = created.id;
  upsertSession(sid, { title: created.title, status: "busy", busySince: Date.now(), activity: `Starting /${name}`, error: null, text: null, command });
  const entry = { command, at: Date.now(), name, args, label: `/${name}`, tries: 0 };
  loose.set(sid, entry);
  if (find) linkFrom(sid, find, command);
  broadcastLive();
  sendLoose(sid, entry).then((err) => { if (err) looseFailed(sid, err); });
  log(`run ${command} in ${sid}`);
  return { session: sid };
}

/**
 * Sends `text` to Tandem's agent `agent` in a new session titled `title`, listed in `others` like runLoose, for a
 * job that has no Tandem command of its own (People's Tidy notes). Resolves {session}.
 */
export async function promptLoose(title, text, agent) {
  needOpencode();
  if (oc.agents && oc.agents.size && !oc.agents.has(agent)) throw httpError(400, `opencode has no ${agent} agent. Run the Tandem install command again, then restart opencode.`);
  const created = await oc.api.createSession(String(title).slice(0, 120));
  const sid = created.id;
  upsertSession(sid, { title: created.title, status: "busy", busySince: Date.now(), activity: `Starting ${title}`, error: null, text: null, command: title });
  const entry = { command: title, at: Date.now(), prompt: text, agent, label: title, tries: 0 };
  loose.set(sid, entry);
  broadcastLive();
  try {
    await oc.api.prompt(sid, text, agent, opt.runModel);
  } catch (e) {
    upsertSession(sid, { status: "idle", activity: null, error: `${title}: ${e.message}` });
    broadcastLive();
    throw e;
  }
  log(`prompt ${agent} "${title}" in ${sid}`);
  return { session: sid };
}

/** /spike <topic>: an investigation with no code changes. Linked to its spike-<name> folder once it exists. */
// A spike's optional timebox (eng-agents Core 4.2.0 /spike --timebox): how long the investigation may take.
export const TIMEBOXES = ["1h", "2h", "4h", "1d"];
export const MAX_LOG = 100000;
/**
 * A spike: a question to answer, or an error log to diagnose (Core 4.3.0 /spike <folder> --log, Builds' Fix a bug from
 * an error log). With a log, the connector makes the spike-log-<name> folder and writes log.md (secrets masked)
 * itself, because a log is many lines and a command argument is one.
 */
export function startSpike({ topic, timebox, log: logText, where }, root = workRoot) {
  const t = String(topic || "").replace(/[\r\n]+/g, " ").trim();
  if (timebox != null && timebox !== "" && !TIMEBOXES.includes(timebox)) throw httpError(400, `The timebox must be one of ${TIMEBOXES.join(", ")}.`);
  const tb = timebox ? ` --timebox ${timebox}` : "";
  if (logText != null && String(logText).trim()) {
    const raw = String(logText).replace(/\r\n?/g, "\n");
    if (raw.length > MAX_LOG) throw httpError(400, `Keep the log under ${MAX_LOG / 1000}k characters: the lines around the first error are enough.`);
    const folder = logFolder(raw, t, root);
    const { text, count } = redactLog(raw);
    const w = String(where || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
    const fence = "````";
    const body = [`# Error log`, "", `Pasted in Builds on ${new Date().toISOString().slice(0, 10)}.${count ? ` ${count} value${count === 1 ? "" : "s"} that looked like secrets or email addresses ${count === 1 ? "was" : "were"} masked.` : ""}`,
      ...(w ? ["", `Where: ${redactLog(w).text}`] : []), ...(t ? ["", `Note: ${redactLog(t).text}`] : []), "", fence + "text", text.replace(/`{4,}/g, "```").trimEnd(), fence, ""].join("\n");
    fs.mkdirSync(path.join(root, folder));
    fs.writeFileSync(path.join(root, folder, "log.md"), body);
    return runLoose("spike", `${folder} --log${tb}`, () => folder).then((r) => ({ ...r, folder }));
  }
  if (!t) throw httpError(400, "Say what to investigate.");
  if (t.length > 500) throw httpError(400, "Keep the question under 500 characters.");
  const before = new Set(spikeFolders());
  // 1.36.0: Workshop names the folder (Core 4.18.0 --name); an older Tandem names it itself, so fall back to the first new one.
  const name = freeName(t, "spike", root, 5);
  const any = () => spikeFolders().find((f) => !before.has(f)) || null;
  return runLoose("spike", `${t}${tb} --name ${name}`, () => (fs.existsSync(path.join(root, `spike-${name}`)) ? `spike-${name}` : any()));
}

/** Masks what looks like a secret or personal data in a log: key=value secrets, bearer tokens, JWTs, keys in
 *  connection strings, and email addresses. {text, count}. A safety net, not a guarantee: Builds asks you to remove
 *  secrets before you paste. */
export function redactLog(input) {
  let count = 0;
  const hit = (s) => { count++; return s; };
  let text = String(input || "");
  text = text.replace(/\b(eyJ[\w-]{6,}\.eyJ[\w-]{6,}\.[\w-]{6,})/g, () => hit("<masked token>"));
  text = text.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{8,}/gi, (m, k) => hit(`${k} <masked>`));
  text = text.replace(/\b((?:password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|apikey|access[_-]?key|account[_-]?key|shared[_-]?access[_-]?key|sharedaccesssignature|sig|token|access[_-]?token|refresh[_-]?token|authorization)\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s;,&"']+)/gi, (m, k) => hit(`${k}<masked>`));
  text = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, () => hit("<email>"));
  return { text, count };
}

/** A new spike-log-<name> folder: up to 5 words from the error's first line (or the note), never one that exists. */
function logFolder(raw, note, root) {
  const lines = raw.split("\n");
  // The exception line names the error best ("System.TimeoutException: ..."); else the first line that sounds like one.
  const first = lines.find((l) => /\b[A-Z][A-Za-z]+(Exception|Error)\b\s*:/.test(l)) || lines.find((l) => /(exception|error|fail|fatal|timeout|refused|denied|not found|\b5\d\d\b)/i.test(l)) || note || lines.find((l) => l.trim()) || "error";
  const words = String(first).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, " ").replace(/^.*?\b([A-Z][A-Za-z]+(?:Exception|Error))\b/, "$1 ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && w.length > 1 && !/^\d+$/.test(w) && !["the", "a", "an", "at", "of", "to", "in", "on", "for", "and", "system", "error", "exception"].includes(w)).slice(0, 5);
  const base = ("spike-log-" + (words.join("-") || "error")).slice(0, 60).replace(/-+$/, "");
  let name = base;
  for (let i = 2; fs.existsSync(path.join(root, name)); i++) name = `${base}-${i}`;
  return name;
}
const spikeFolders = () => ((model && model.items) || []).filter((i) => /^spike-/.test(i.folder)).map((i) => i.folder);

/** The .work folders with a prefix, from the last read of .work. */
const foldersWith = (prefix) => ((model && model.items) || []).filter((i) => i.folder.startsWith(prefix)).map((i) => i.folder);
/** A find() for linkFrom: the first <prefix> folder that was not there when the session started. */
const firstNew = (prefix) => {
  const before = new Set(foldersWith(prefix));
  return () => foldersWith(prefix).find((f) => !before.has(f)) || null;
};

/** /docs <what to document>: the writer asks where the doc lives and who reads it, then writes it and
 *  .work/docs-<name>/sources.md for the fact check. Linked to that folder once it exists. */
export function startDocs({ target }) {
  const t = String(target || "").replace(/[\r\n]+/g, " ").trim();
  if (!t) throw httpError(400, "Say what to document.");
  if (t.length > 500) throw httpError(400, "Keep it under 500 characters.");
  const name = freeName(t, "docs", workRoot, 5);
  const any = firstNew("docs-");
  return runLoose("docs", `${t} --name ${name}`, () => (fs.existsSync(path.join(workRoot, `docs-${name}`)) ? `docs-${name}` : any()));
}

// What /tsd takes: a product name from the repo map, or repo folders separated by spaces (eng-agents core/commands/tsd.md).
export const TSD_TARGET = /^[A-Za-z0-9][A-Za-z0-9 ._\/-]{0,299}$/;
/** /tsd <product or repo folders>: a technical spec with diagrams, in .work/tsd-<name>/. Linked to that folder once
 *  it exists (an existing tsd- folder for the same product is updated in place, so the session links when it changes). */
export function startTsd({ target }) {
  const t = String(target || "").replace(/\s+/g, " ").trim();
  if (!t) throw httpError(400, "Name the product, or the repo folders.");
  if (!TSD_TARGET.test(t) || /(^|[\/])\.\.([\/]|$)/.test(t)) throw httpError(400, "A product name or repo folders separated by spaces: letters, numbers, spaces, dots, dashes, underscores and /.");
  return runLoose("tsd", t, firstNew("tsd-"));
}

/**
 * The PR number in an Azure DevOps pull request link (.../_git/<repo>/pullrequest/<number>), and the link
 * without its query or hash. Null if it is not one.
 */
export function prFromUrl(url) {
  const u = String(url || "").trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (u.length > 500 || /[\s"'`<>|&;$\\]/.test(u)) return null;
  const m = /^https?:\/\/[^/]+\/.+\/_git\/[^/]+\/pullrequest\/(\d{1,10})$/i.exec(u);
  return m ? { id: m[1], url: u } : null;
}

/**
 * /pr-review <link> [again] [run]: a first-pass review of someone else's PR (eng-agents Core 2.6.0). It only
 * writes .work/pr-<id>/ and never posts. `run` (Core 4.28.0) also runs the repo's suite and UI checks on the PR's
 * commit in a throwaway worktree and reports the Acceptance flows it touches. Linked to that folder once it exists; until then it is listed in
 * `others` so a failure (repo not cloned, ADO not set up) still shows.
 */
export function startReview({ url, again, run }) {
  const pr = prFromUrl(url);
  if (!pr) throw httpError(400, "Paste the pull request's link from Azure DevOps. It ends in /pullrequest/<number>.");
  const folder = `pr-${pr.id}`;
  const busy = (sid) => sid && sessions.get(sid) && sessions.get(sid).status !== "idle";
  const existing = folderForToken(folder);
  if (existing && busy(currentSession(existing))) throw httpError(409, `PR ${pr.id} is already being reviewed.`);
  for (const [sid, e] of loose) {
    if (busy(sid) && e.command.startsWith(`/pr-review ${pr.url}`)) throw httpError(409, `PR ${pr.id} is already being reviewed.`);
  }
  return runLoose("pr-review", `${pr.url}${again ? " again" : ""}${run ? " run" : ""}`, () => folderForToken(folder));
}

/**
 * /validate <product> [-- <branch>] (eng-agents Core 4.29.0): a release check. Runs every repo's regression suite on
 * the branch (or the default branch) in throwaway worktrees and writes .work/validate-<product>-<time>/ with the flows
 * it proved, the evidence for each failure and a Release: line. Builds' Ship check starts it from a release check.
 * Linked to that folder once it exists.
 */
export function startValidate({ product, ref }) {
  const name = String(product || "").replace(/[\r\n"]+/g, " ").trim();
  if (!name || name.length > 120) throw httpError(400, "Name the product to check.");
  const r = String(ref || "").trim();
  if (r && (!/^[A-Za-z0-9._\/-]{1,120}$/.test(r) || r.includes("..") || r.startsWith("-"))) throw httpError(400, "A branch name: letters, numbers, dots, dashes, underscores and /.");
  return runLoose("validate", `${name}${r ? " -- " + r : ""}`, firstNew("validate-"));
}

/** /onboard-repo <folder>: draft the repo's guide (AGENTS.md) for the person to review. */
export function onboardRepo({ repo }) {
  const name = repoFolderName(repo);
  if (!fs.existsSync(path.join(opt.workspace, name, ".git"))) throw httpError(404, `${name} is not a git repo in the workspace.`);
  // Quoted when a folder name has a space ("Platform/Lighthouse Edge/ui"), so the agent reads it as one path.
  return runLoose("onboard-repo", name.includes(" ") ? `"${name}"` : name, null);
}

// ------------------------------------------------------------------ repos

// "repo" or "Category/repo", up to REPO_DEPTH folders deep ("Platform/Lighthouse/ui").
function repoFolderName(name) {
  const n = repoFolder(name);
  if (!n) throw httpError(400, `"${String(name || "").trim()}" is not a valid repo folder name.`);
  return n;
}

/** The folder name a git URL clones to: its last path part without .git. Null if it is not a git URL. */
export function repoNameFromUrl(url) {
  const u = String(url || "").trim();
  if (!u || /\s/.test(u) || u.startsWith("-")) return null;
  const ok = /^https?:\/\/[^/]+\/.+/i.test(u) || /^ssh:\/\/[^/]+\/.+/i.test(u) || /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:.+/.test(u);
  if (!ok) return null;
  const last = u.replace(/[?#].*$/, "").replace(/\/+$/, "").split(/[/:]/).pop().replace(/\.git$/i, "");
  return /^[A-Za-z0-9._-]{1,100}$/.test(last) && !last.startsWith(".") && !last.startsWith("-") ? last : null;
}

function git(args, cwd) {
  return new Promise((resolve) => {
    let out = "";
    let p;
    try {
      // No terminal prompts (they would hang with no terminal). Credential helpers, such as Git Credential
      // Manager's sign-in window, still work.
      p = spawn("git", args, { cwd, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    } catch (e) {
      return resolve({ code: -1, out: e.message });
    }
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", (e) => resolve({ code: -1, out: e.code === "ENOENT" ? "git is not installed." : e.message }));
    p.on("close", (code) => resolve({ code, out: out.trim() }));
  });
}

const REPO_MAP_HEAD = `# Workspace repo map

Agents: use this file to choose repos for a work item. Match the work item to a repo by what each one is.

Started by Dispatch. Add detail as the workspace grows: products, a glossary, and how the repos depend on each other (the full template is company/repo-map.template.md in the eng-agents repo).
`;
const REPOS_SECTION = `## Repos

One row per repo folder in this workspace.

| Folder | What it is (one line) | Stack | Shared? |
|---|---|---|---|
`;

/**
 * Add a repo row to the workspace repo map (AGENTS.md), creating the map if there is none. A repo already
 * named in the Repos table is left alone. Returns "created", "added" or "listed".
 */
export function addToRepoMap(workspace, folder, about) {
  const file = path.join(workspace, "AGENTS.md");
  const what = String(about || "").replace(/[\r\n|]+/g, " ").replace(/\s+/g, " ").trim() || "TODO(you): what it is, in one line";
  const row = `| ${folder} | ${what} | | No |\n`;
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `${REPO_MAP_HEAD}\n${REPOS_SECTION}${row}`);
    return "created";
  }
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Repos\s*$/i.test(l));
  if (start < 0) {
    fs.writeFileSync(file, `${text.replace(/\s*$/, "\n")}\n${REPOS_SECTION}${row}`);
    return "added";
  }
  // The table: the first run of lines starting with "|" after the heading.
  let i = start + 1;
  while (i < lines.length && !lines[i].startsWith("|") && !/^##\s/.test(lines[i])) i++;
  let last = -1;
  for (let j = i; j < lines.length && lines[j].startsWith("|"); j++) {
    last = j;
    const cell = lines[j].split("|")[1];
    if (cell && cell.trim().toLowerCase() === folder.toLowerCase()) return "listed";
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  if (last < 0) lines.splice(start + 1, 0, "", ...REPOS_SECTION.trim().split("\n").slice(2), row.trimEnd());
  else lines.splice(last + 1, 0, row.trimEnd());
  fs.writeFileSync(file, lines.join(eol));
  return "added";
}

/**
 * The category folder to clone into: null for the top of the workspace, else a folder path such as "Platform" or
 * "Platform/Lighthouse Edge" (up to REPO_DEPTH - 1 folders). Missing folders are made by addRepo; none of them
 * can be a repo itself (repos inside repos are not listed).
 */
export function categoryFolder(workspace, category) {
  const raw = String(category == null ? "" : category).trim();
  if (!raw) return null;
  const c = repoFolder(raw);
  if (!c || c.split("/").length > REPO_DEPTH - 1) throw httpError(400, `"${raw}" is not a valid category folder. Use folder names separated by /, such as Platform or Platform/Lighthouse, at most ${REPO_DEPTH - 1} deep.`);
  let at = workspace;
  for (const part of c.split("/")) {
    at = path.join(at, part);
    const shown = path.relative(workspace, at).replace(/\\/g, "/");
    if (fs.existsSync(path.join(at, ".git"))) throw httpError(400, `${shown} is a repo, not a category folder. Pick another category.`);
    if (fs.existsSync(at) && !fs.statSync(at).isDirectory()) throw httpError(409, `There is a file named ${shown} in the workspace. Pick another category.`);
  }
  return c;
}

/**
 * Clone a repo into the workspace by its git URL, at the top or in a category folder (<category>/<repo>),
 * and list it in the repo map.
 */
export async function addRepo({ url, about, category }) {
  const name = repoNameFromUrl(url);
  if (!name) throw httpError(400, "That does not look like a git URL. Copy the clone URL from the repo's page, for example https://github.com/owner/repo.git");
  const cat = categoryFolder(opt.workspace, category);
  const parent = cat ? path.join(opt.workspace, cat) : opt.workspace;
  const folder = cat ? `${cat}/${name}` : name;
  const dest = path.join(parent, name);
  if (fs.existsSync(dest)) throw httpError(409, `There is already a ${folder} folder in the workspace.`);
  // The first category folder that is not there yet, so a failed clone removes only what it made.
  let madeCategory = null;
  if (cat) {
    let at = opt.workspace;
    for (const part of cat.split("/")) { at = path.join(at, part); if (!fs.existsSync(at)) { madeCategory = at; break; } }
    fs.mkdirSync(parent, { recursive: true });
  }
  const r = await git(["clone", "--", String(url).trim(), name], parent);
  if (r.code !== 0) {
    fs.rmSync(dest, { recursive: true, force: true });
    if (madeCategory) fs.rmSync(madeCategory, { recursive: true, force: true });
    const auth = /authentication|could not read username|permission denied|403|401|terminal prompts disabled/i.test(r.out);
    const msg = r.out.split(/\r?\n/).filter(Boolean).slice(-2).join(" ");
    throw httpError(auth ? 403 : 502, auth
      ? `git could not sign in to clone ${name}. Sign in to your git host on this computer once (for example by cloning any private repo in a terminal, or with gh auth login for GitHub), then try again. git said: ${msg}`
      : `git could not clone ${name}: ${msg}`);
  }
  const map = addToRepoMap(opt.workspace, folder, about);
  await refresh();
  log(`cloned ${folder} into the workspace (repo map: ${map})`);
  return { folder, repoMap: map };
}

// ------------------------------------------------------------------ ADO

/** Is ADO set up for Tandem? True when its config.json lists at least one connection. */
export function adoConfigured() {
  const file = opt && opt.config ? opt.config : path.join(os.homedir(), ".config", "eng-agents", "config.json");
  try {
    const c = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
    if (c && Array.isArray(c.connections)) return c.connections.length > 0;
    if (c && c.connections && typeof c.connections === "object") return Object.keys(c.connections).length > 0;
    return !!(c && (c.serverUrl || c.server));
  } catch {
    return false;
  }
}
