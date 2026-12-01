// opencode connector: Chat's suggested next prompt (connector 1.29.0, Chat 4.1.0, docs/chat.md). Chat's Changes view
// left in connector 1.42.0.
//
// Suggested next prompt: after a turn, one short message you might send next, written by the chat's model in a
// scratch session that only sees the last exchange (never the files, never the whole chat), then deleted. Read only:
// it asks Tandem's chat agent, or opencode's plan agent. Off in Settings (opencode connector, Suggest a next prompt).

import { log } from "./context.mjs";
import { oc } from "./opencode-state.mjs";
import { chatSessionOf } from "./chat.mjs";

/* ---------- suggested next prompt ---------- */

const suggested = new Map(); // session -> {key, text}
export const SUGGEST_AGENTS = ["chat", "plan"];
/** Tests start fresh. */
export function resetSuggest() { suggested.clear(); }
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + "..." : t; };

/** The prompt the scratch session gets: only the last exchange, cut short. */
export function suggestPrompt(you, agent) {
  return [
    "Below is the end of a conversation between a developer and a coding agent.",
    "",
    `Developer: ${clip(you, 1500)}`,
    "",
    `Agent: ${clip(agent, 3000)}`,
    "",
    "Write the one message the developer is most likely to send next, in their own words, under 15 words.",
    "Reply with only that message: no quotes, no preamble. If nothing obvious comes next, reply NONE.",
  ].join("\n");
}
/** Cleans the model's answer to one line, or null for NONE or nothing usable. */
export function cleanSuggestion(text) {
  const t = String(text || "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "";
  const s = t.replace(/^["'`]+|["'`]+$/g, "").replace(/^(developer|you|message)\s*:\s*/i, "").trim();
  if (!s || /^none\.?$/i.test(s) || s.length > 160) return null;
  return s;
}

/** chat.suggest: {text | null}. The same last answer gives the same suggestion without asking again. */
export async function chatSuggest({ session }, { config, local = false } = {}) {
  // 1.33.0: off for a local or self-hosted model too, where one more request per answer queues behind the chat.
  if ((config && config.suggestPrompts === false) || local) return { text: null, off: true };
  const sid = chatSessionOf(session);
  if (!oc.connected || !oc.api || !oc.api.promptWait || !oc.api.deleteSession) return { text: null };
  const list = await oc.api.messages(sid, 12);
  let you = "", agent = "", key = "";
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (!agent && m.role === "assistant" && m.text) { agent = m.text; key = `${list.length}:${String(m.text).length}`; continue; }
    if (agent && m.role === "user" && m.text) { you = m.text; break; }
  }
  if (!agent) return { text: null };
  const was = suggested.get(sid);
  if (was && was.key === key) return { text: was.text };
  const names = oc.agents && oc.agents.size ? oc.agents : new Set(SUGGEST_AGENTS);
  const pick = SUGGEST_AGENTS.find((a) => names.has(a)) || null;
  let scratch = null, text = null;
  try {
    scratch = await oc.api.createSession("Workshop: suggested next prompt");
    text = cleanSuggestion(await oc.api.promptWait(scratch.id, { text: suggestPrompt(you, agent), agent: pick }));
  } catch (e) {
    log(`suggested prompt: ${e.message}`);
  } finally {
    if (scratch) oc.api.deleteSession(scratch.id).catch(() => {});
  }
  suggested.set(sid, { key, text });
  return { text };
}
