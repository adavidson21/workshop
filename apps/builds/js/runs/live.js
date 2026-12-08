/* Builds 6.13.0: what opencode is doing right now, in an open card's popup. main.js polls the opencode connector's
   chat.messages for the open card's session while the popup is open (every 2.5 s while it works, once when idle) and
   keeps the newest turn's gist here: its thinking, its last few tool calls and its last words. No DOM. */
import { S } from './state.js';
import { h } from './view.js';

// Builds 8.5.0: the panel is about twice as wide, so it keeps more (shared/live-feed.js: 2000 chars of thinking, 1600
// of last words). Tasks 13.6.0 reads the same gist for a task's run panel.
export { pickLive } from '../../../../shared/live-feed.js';

/** The session's feed, or null before the first read. */
export const liveOf = sid => (sid && S.liveFeed && S.liveFeed[sid]) || null;

/** The "Right now" block for a popup. `busy`: the session works (from the live state, fresher than the feed). */
export function liveHtml(sid, busy) {
  if (!sid) return '';
  const f = liveOf(sid);
  if (!f) return busy ? '<section class="ln-live on" aria-live="polite"><p class="ln-lh"><span class="ln-ldot"></span>Right now</p><p class="dim">Looking…</p></section>' : '';
  if (!f.think && !f.tools.length && !f.text) return '';
  const on = busy || f.busy;
  const tools = f.tools.length ? `<ul class="ln-ltools" role="list">${f.tools.map(t =>
    `<li class="s-${h(t.status)}"><span class="ln-lst" aria-hidden="true"></span>${h(t.name)}</li>`).join('')}</ul>` : '';
  const think = f.think ? `<p class="ln-lthink"><span class="ln-lk">Thinking</span>${h(f.think)}</p>` : '';
  const said = f.text ? `<p class="ln-lsaid">${h(f.text)}</p>` : '';
  return `<section class="ln-live${on ? ' on' : ''}" aria-live="polite"><p class="ln-lh"><span class="ln-ldot"></span>${on ? 'Right now' : 'Last thing it did'}` +
    `${on && f.activity ? `<span class="ln-lact">${h(f.activity)}</span>` : ''}</p>${think}${tools}${on ? '' : said}</section>`;
}
