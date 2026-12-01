// opencode connector: the context opencode loads in every session, so Workshop can show and edit it
// (docs/opencode.md, Workshop manages the context). Workshop only, not in eng-agents.
//
// opencode forgets everything between sessions; it only knows what is in files it loads each time. Tandem
// (eng-agents) arranges those files in layers. This file reads and writes the ones a person owns:
//
//   personal  ~/.config/eng-agents/personal/AGENTS.md  your preferences (private; eng-agents is public)
//   company   ~/.config/eng-agents/overlay/AGENTS.md   company rules (work computer only)
//   memory    ~/.config/eng-agents/memory.md           /memory -global rules (opencode.json instructions)
//   guide     <workspace>/<repo>/AGENTS.md             one repo's guide (AGENTS.local.md when that exists)
//
// Only these paths, never one a caller names. Personal and company are layers that Tandem's install copies into
// opencode's own AGENTS.md (~/.config/opencode/AGENTS.md, between eng-agents markers). Saving one also rewrites
// that layer's section there, the way install.ps1 writes it, so new chats use it without reinstalling.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { httpError, log, opt } from "./context.mjs";
import { listRepos } from "./tandem-health.mjs";
import { model } from "./model.mjs";
import { guideFacts } from "./knowledge.mjs";

export const MAX_CONTEXT = 200000; // characters, for any one file
export const BEGIN = "<!-- eng-agents:begin";
export const END = "<!-- eng-agents:end -->";

const LAYERS = {
  personal: { label: "Your preferences", layer: "Personal", rel: ["eng-agents", "personal", "AGENTS.md"] },
  company: { label: "Company rules", layer: "Company", rel: ["eng-agents", "overlay", "AGENTS.md"] },
  memory: { label: "Rules for every repo (/memory -global)", layer: null, rel: ["eng-agents", "memory.md"] },
};

/** Where the files are: the home folder Tandem uses (USERPROFILE on Windows, as install.ps1 does). */
export function contextHome(env = process.env) {
  return (process.platform === "win32" && env.USERPROFILE) || os.homedir();
}

export function layerPath(id, home = contextHome()) {
  const l = LAYERS[id];
  if (!l) throw httpError(400, `There is no context file "${id}".`);
  return path.join(home, ".config", ...l.rel);
}

/** opencode's own AGENTS.md, where Tandem's install puts its layers. */
export const installedPath = (home = contextHome()) => path.join(home, ".config", "opencode", "AGENTS.md");

function readText(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_CONTEXT * 4) return null;
    return fs.readFileSync(file, "utf8").replace(/^﻿/, "");
  } catch {
    return null;
  }
}

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/** Text with its <!-- --> notes taken out and trimmed: what install.ps1 puts in a layer's section. */
export const stripNotes = (text) => String(text || "").replace(/<!--[\s\S]*?-->/g, "").trim();

/**
 * opencode's AGENTS.md with one layer's section replaced, added or removed, inside the eng-agents markers, the way
 * install.ps1 writes it ("# eng-agents: <Layer> layer", blank line, body). Personal goes after Core, Company last.
 * Null when the file has no eng-agents block (Tandem is not installed there): nothing to update then.
 */
export function withLayerSection(installed, layer, body) {
  const text = String(installed || "");
  const bi = text.indexOf(BEGIN);
  const ei = text.indexOf(END);
  if (bi < 0 || ei < bi) return null;
  const headEnd = text.indexOf("-->", bi) + 3;
  const inner = text.slice(headEnd, ei);
  // Split the block into its sections, keeping each one's own text.
  const parts = inner.split(/\n(?=# eng-agents: \S+ layer\s*\n)/);
  const lead = /^\s*# eng-agents: /.test(parts[0]) ? "" : parts.shift();
  const sections = parts.map((p) => ({ name: (/^\s*# eng-agents: (\S+) layer/.exec(p) || [])[1] || "", text: p.replace(/^\n+/, "").replace(/\s+$/, "") }));
  const kept = sections.filter((s) => s.name !== layer);
  const clean = stripNotes(body);
  if (clean) {
    const mine = { name: layer, text: `# eng-agents: ${layer} layer\n\n${clean}` };
    const order = ["Core", "Personal", "Company"];
    const at = kept.findIndex((s) => order.indexOf(s.name) > order.indexOf(layer));
    if (at < 0) kept.push(mine); else kept.splice(at, 0, mine);
  }
  const block = `${lead.replace(/\s+$/, "")}\n\n${kept.map((s) => `${s.text}\n`).join("\n")}\n`;
  return text.slice(0, headEnd) + block + text.slice(ei);
}

function workspace() {
  if (!opt || !opt.workspace) throw httpError(409, "Set the workspace folder in opencode settings first.");
  if (!fs.existsSync(opt.workspace)) throw httpError(409, `The workspace folder ${opt.workspace} does not exist.`);
  return opt.workspace;
}

/** The repo folders opencode works on (hidden ones left out), as the rest of the connector lists them. */
function repoFolders(ws) {
  return model && Array.isArray(model.repos) && model.repos.length ? model.repos.map((r) => r.folder).filter(Boolean) : listRepos(ws);
}

/** A repo's guide file: AGENTS.local.md when it exists (the team committed AGENTS.md), else AGENTS.md. */
export function guidePath(ws, folder) {
  const f = String(folder || "");
  if (!f || f.split("/").some((p) => !p || p === "." || p === "..") || /[\\:]/.test(f)) throw httpError(400, "That is not a repo folder.");
  if (!repoFolders(ws).includes(f)) throw httpError(404, `There is no repo "${f}" in the workspace.`);
  const dir = path.join(ws, ...f.split("/"));
  const local = path.join(dir, "AGENTS.local.md");
  return fs.existsSync(local) ? local : path.join(dir, "AGENTS.md");
}

/** context.list: every file opencode loads that you own, and each repo's guide. Texts are not included. */
export function contextList({ home = contextHome() } = {}) {
  const layers = Object.entries(LAYERS).map(([id, l]) => {
    const file = layerPath(id, home);
    const text = readText(file);
    return { id, label: l.label, path: file, exists: text !== null, rules: text === null ? 0 : stripNotes(text).split(/\r?\n/).filter((x) => /^\s*[-*]\s+\S/.test(x)).length };
  });
  const installed = readText(installedPath(home));
  let ws = null, repos = [];
  try {
    ws = workspace();
    repos = repoFolders(ws).map((folder) => {
      const file = guidePath(ws, folder);
      const text = readText(file);
      return { folder, path: file, guide: text === null ? null : path.basename(file), remembered: text === null ? 0 : guideFacts(text).remembered.length };
    });
  } catch { /* no workspace yet: the layers still show */ }
  return { layers, tandem: installed !== null && installed.includes(BEGIN), workspace: ws, map: ws ? path.join(ws, "AGENTS.md") : null, repos };
}

function target({ id, repo }, home) {
  if (id === "guide") return { file: guidePath(workspace(), repo), layer: null };
  return { file: layerPath(id, home), layer: LAYERS[id].layer };
}

/** context.read: one file's text ("" when it does not exist yet). */
export function contextRead(args, { home = contextHome() } = {}) {
  const { file } = target(args, home);
  const text = readText(file);
  return { path: file, exists: text !== null, text: text || "" };
}

/**
 * context.write: save one file. Personal and company also update their section in opencode's AGENTS.md (when
 * Tandem is installed there), so new chats use them. Returns {path, applied}.
 */
export function contextWrite(args, { home = contextHome() } = {}) {
  const text = String(args.text ?? "");
  if (text.length > MAX_CONTEXT) throw httpError(400, "That is too long for a context file.");
  const { file, layer } = target(args, home);
  if (args.id === "guide" && !fs.existsSync(file) && !text.trim()) throw httpError(400, "Write something first.");
  writeAtomic(file, text.endsWith("\n") || !text ? text : `${text}\n`);
  let applied = false;
  if (layer) {
    const inst = installedPath(home);
    const now = readText(inst);
    const next = now === null ? null : withLayerSection(now, layer, text);
    if (next !== null && next !== now) { writeAtomic(inst, next); applied = true; }
    else if (next !== null) applied = true;
  }
  log(`context: wrote ${file}${applied ? " and opencode's AGENTS.md" : ""}`);
  return { path: file, applied };
}
