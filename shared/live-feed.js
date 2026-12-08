/* What opencode is doing right now in one session (Builds 6.13.0, shared since Tasks 13.6.0 so a task's run panel
   shows the same "Right now" as Builds). Feed it the opencode connector's chat.messages answer; it keeps the newest
   turn's gist: its thinking, its last few tool calls and its last words. No DOM. */

const THINK_MAX = 2000;
const TEXT_MAX = 1600;
export const tail = (s, n) => { const t = String(s || '').replace(/\s+\n/g, '\n').trim(); return t.length > n ? '…' + t.slice(-n).replace(/^\S*\s/, '') : t; };

/** The newest assistant work after the last thing you (or a command) sent: {busy, activity, think, tools, text, at}. */
export function pickLive(r, { think: thinkMax = THINK_MAX, text: textMax = TEXT_MAX, tools: toolMax = 6 } = {}) {
  if (!r || !Array.isArray(r.turns)) return null;
  const turns = r.turns;
  let i = turns.length - 1;
  while (i >= 0 && turns[i].role !== 'you') i--;
  const parts = turns.slice(i + 1).filter(t => t.role === 'tandem').flatMap(t => t.parts || []);
  let think = '', text = '';
  const tools = [];
  for (const p of parts) {
    if (p.type === 'reasoning' && p.text) think = p.text;
    else if (p.type === 'text' && p.text) text = p.text;
    else if (p.type === 'tool') tools.push({ name: String(p.title || p.tool || 'Tool'), status: p.status || 'completed' });
    else if (p.type === 'subtask') tools.push({ name: 'Handed to ' + (p.agent || 'a subagent'), status: 'running' });
  }
  return { busy: !!r.busy, activity: r.activity || '', think: tail(think, thinkMax), tools: tools.slice(-toolMax), text: tail(text, textMax), at: Date.now() };
}
