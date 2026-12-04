// opencode connector: Writing voice (Settings, Writing; docs/writing.md). Workshop only, not in the eng-agents
// live server.
//
// voice.run sends one prompt that Settings or Notes built (a style guide from samples, or a document to clean up) to opencode in a new
// session, with the read-only "plan" agent when opencode has one, so a draft that happens to contain
// instructions cannot make the agent edit files or run commands. voice.result reads the reply back: the last
// assistant message of that session. Nothing is written to disk here; the samples and rules are Settings' data.

import { httpError, log, opt } from "./context.mjs";
import { needAi } from "./chat.mjs";
import { oc, sessions, upsertSession } from "./opencode-state.mjs";

export const MAX_PROMPT = 60000; // characters
// "cleanup" (1.35.0): Notes' Clean up this document (apps/notes/js/cleanup.js builds the prompt). Same read-only
// agent, same one prompt in, one reply out: no tools to call, which a small local model handles best.
// "rewrite" and "learn" served Rewrite a draft, which left Chat in 5.0.0; they left this list in 1.43.0.
export const KINDS = ["style", "cleanup"];
const TITLES = { style: "Writing: build style guide", cleanup: "Notes: clean up a document" };
const MAX_REPLY = 40000;
export const READ_ONLY_AGENT = "plan";
export const NO_TOOLS = { "*": false };

// session id -> {kind, at}, for this start of the connector.
const runs = new Map();
export function resetVoice() {
  runs.clear();
}

const busy = (sid) => !!(sid && sessions.get(sid) && sessions.get(sid).status !== "idle");

/** The agent to use: opencode's read-only "plan", else Tandem's read-only "chat", else opencode's default. */
export function agentFor(agents) {
  if (agents && agents.has(READ_ONLY_AGENT)) return READ_ONLY_AGENT;
  if (agents && agents.has("chat")) return "chat";
  return undefined;
}

/** Start a Writing run. `prompt` is the whole message; Settings builds it (apps/settings/js/voice-model.js). */
export async function runVoice({ kind, prompt }, { config } = {}) {
  needAi(config);
  if (!KINDS.includes(kind)) throw httpError(400, "Unknown Writing step.");
  const text = String(prompt || "").trim();
  if (!text) throw httpError(400, "The prompt is empty.");
  if (text.length > MAX_PROMPT) throw httpError(400, "That is too much text at once. Remove some samples or shorten the draft.");
  if (!oc.connected || !oc.api) throw httpError(503, "opencode is not connected.");
  const title = TITLES[kind];
  const created = await oc.api.createSession(title);
  const sid = created.id;
  upsertSession(sid, { title: created.title || title, status: "busy", busySince: Date.now(), activity: `Starting ${title}`, error: null, text: null, command: title });
  runs.set(sid, { kind, at: Date.now() });
  try {
    // Clean up needs no tools: switching them all off keeps their definitions out of the prompt (about 9K characters
    // with opencode 1.19), which a local model would otherwise read before every clean up (1.35.0).
    await oc.api.prompt(sid, text, agentFor(oc.agents), opt ? opt.runModel : null, kind === "cleanup" ? NO_TOOLS : undefined);
  } catch (e) {
    upsertSession(sid, { status: "idle", activity: null, error: `${title}: ${e.message}` });
    throw e;
  }
  log(`writing ${kind} started in ${sid}`);
  return { session: sid };
}

/** Where a run is: 'running', 'done' with `text` (the agent's last reply), or 'failed' with `error`. */
export async function voiceResult({ session }, { config } = {}) {
  needAi(config);
  if (!runs.has(session)) throw httpError(404, "That Writing run is not known. Start it again.");
  // While it runs, how much of the reply has streamed in, so a long clean up on a slow model can show progress.
  if (busy(session)) { const s = sessions.get(session); return { state: "running", chars: s && typeof s.text === "string" ? s.text.length : 0 }; }
  const s = sessions.get(session);
  if (s && s.error) return { state: "failed", error: s.error };
  if (!oc.connected || !oc.api) throw httpError(503, "opencode is not connected.");
  const turns = await oc.api.messages(session, 20);
  const last = turns.filter((m) => m.role === "assistant" && m.text).pop();
  if (!last) return { state: "failed", error: "The agent ended without a reply. Try again." };
  return { state: "done", text: last.text.slice(0, MAX_REPLY) };
}
