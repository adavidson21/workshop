/* Tasks: the agent queue (Tasks 12.0.0; Workshop project docs claude/workshop-vision-v2.md and
   claude/work-items-source-v1-plan.md). Tasks is the queue of what Tandem's builds need from you, plus PR reviews.

   - Agents on Today: Builds' `agents` summary card (builds.summary, Builds 6.2.0): answer Tandem, teach a gap, approve
     a plan, publish a PR. Rows only, read from Builds; clicking one opens it in Builds. Tasks stores nothing for them.
   - Personal tasks: Workshop's Settings shows Tasks' `personalTasks` switch (app.json settings, Workshop
     docs/app-settings.md), on by default since 12.3.0 (off from 12.0.0, which hid a new person's first tasks). Off: tasks that are not PR reviews are hidden everywhere in Tasks (the
     shared `shown` filter in state.js); nothing is deleted, and turning it on brings them all back. On Tasks' own
     site there is no switch and personal tasks always show.

   agentRowsOf and personalShownWith are pure (test/agent-queue.test.mjs). */

import { placeName } from '../../../shared/sent.js';
import { setRunsEnv } from './agent-runs.js';

const SETTING = 'personalTasks';
let env = null;
let personal = true; // Tasks' own site, or a Workshop that does not know the switch: everything shows
let linked = false;

/** The agents card's rows from Builds' summary envelope: [{id, title, note, route, flag}] (at most 50). */
export function agentRowsOf(e) {
  if (!e || e.schema !== 'builds.summary' || !Array.isArray(e.items)) return [];
  const card = e.items.find(c => c && c.id === 'agents' && c.kind === 'list' && Array.isArray(c.rows));
  if (!card) return [];
  const str = v => (typeof v === 'string' ? v : '');
  return card.rows.filter(r => r && typeof r.id === 'string' && str(r.title)).slice(0, 50)
    .map(r => ({ id: r.id, title: str(r.title).slice(0, 200), note: str(r.note).slice(0, 80), route: str(r.route).slice(0, 200), flag: r.flag === 'urgent' ? 'urgent' : '' }));
}

/** Tasks 13.4.0: what the agents finished this week, from Builds` `done-week` card: [{id, title, note, route, due}]
 *  (at most 20). The weekly recap lists them under "Agent work this week" and Copy recap includes them. */
export function shippedRowsOf(e) {
  if (!e || e.schema !== 'builds.summary' || !Array.isArray(e.items)) return [];
  const card = e.items.find(c => c && c.id === 'done-week' && c.kind === 'list' && Array.isArray(c.rows));
  if (!card) return [];
  const str = v => (typeof v === 'string' ? v : '');
  return card.rows.filter(r => r && typeof r.id === 'string' && str(r.title)).slice(0, 20)
    .map(r => ({ id: r.id, title: str(r.title).slice(0, 200), note: str(r.note).slice(0, 80), route: str(r.route).slice(0, 200), due: /^\d{4}-\d{2}-\d{2}$/.test(str(r.due)) ? r.due : '' }));
}
export const shippedRows = () => (linked ? shippedRowsOf(env) : []);

/** Whether a task shows with personal tasks on or off: PR reviews always do. */
export const personalShownWith = (on, t) => !!on || !!(t && t.pr);
export const personalShown = t => personalShownWith(personal, t);
export const personalOn = () => personal;
export const agentRows = () => agentRowsOf(env);
export const agentsLinked = () => linked;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** What a run needs from you, by its folder ("Publish", "Review root cause"), for the step chip on its task's row. */
export const agentNote = folder => { const r = folder ? agentRows().find(x => x.id === folder) : null; return r ? r.note : ''; };

/** Tasks 13.5.0 (UX review 2A): agent work that needs you and was not started from a task, as one row at the bottom
 *  of Today (a run started from a task shows on that task's row instead, so it is never listed twice). `linked`: the
 *  folders of runs started from tasks. Empty when there is none, or outside Workshop. */
export function agentsHtml(linked = new Set()) {
  const rows = agentRows().filter(r => !linked.has(r.id));
  if (!linked || !rows.length || !agentsLinked()) return '';
  const first = rows[0], more = rows.length - 1;
  return `<section class="tagents other" aria-label="Other agent work"><div class="row agent${rows.some(r => r.flag) ? ' urgent' : ''}"><button class="lnk agent-open" data-agent-open="${more ? '' : esc(first.route)}" data-tip="${esc(rows.map(r => `${r.note}: ${r.title}`).join('. '))}. Open in ${esc(placeName('builds'))}">`
    + `<span class="aoth">Other agent work</span> <b>${esc(first.note)}</b> <span>${esc(first.title)}</span>${more ? ` <span class="soft">and ${more} more</span>` : ''}</button></div></section>`;
}

/** One line when personal tasks are off, so a hidden list is never a surprise. */
export function personalOffHtml(hidden) {
  if (personal || !hidden) return '';
  return `<p class="hint agent-hint">Tasks shows your agent queue and PR reviews. ${hidden} personal task${hidden === 1 ? ' is' : 's are'} hidden; turn on Personal tasks under Tasks in Workshop Settings, Apps, to see ${hidden === 1 ? 'it' : 'them'}.</p>`;
}

/** Inside Workshop: read Builds' summary and the Personal tasks switch, now and on every change. */
export function startAgentQueue(ws, embedded, onChange = () => {}) {
  if (!ws || !embedded) return;
  linked = true;
  const read = () => ws.data.get('summary', { app: 'builds' }).then(e => { env = e; setRunsEnv(e); onChange(); }, () => {});
  read();
  try { ws.data.subscribe('summary', read, { app: 'builds' }); } catch { /* no data backend */ }
  const setFrom = values => {
    const v = values && values[SETTING];
    const next = typeof v === 'boolean' ? v : true; // unset: on (Tasks 12.3.0), so a new person's tasks never vanish
    if (next !== personal) { personal = next; onChange(); }
  };
  (async () => {
    try {
      if (!ws.appSettings || !(await ws.appSettings.declared()).some(d => d.id === SETTING)) return;
      const all = await ws.data.get('app-settings', { app: 'settings' }).catch(() => null);
      const item = all && Array.isArray(all.items) ? all.items.find(x => x && x.id === 'tasks') : null;
      setFrom(item && item.values);
      ws.appSettings.subscribe(setFrom);
    } catch { /* settings cannot be read: everything shows */ }
  })();
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest && e.target.closest('[data-agent-open]');
    if (!b) return;
    e.preventDefault();
    ws.open({ app: 'builds', path: b.getAttribute('data-agent-open') || '' }).catch(() => {});
  });
}
