/* Tasks 13.6.0: a task's live run panel (from the 2026-12-07 UX review, pick 1B). Opening a task with an agent run puts
   that run first: where it is in one line ("Build, 3 of 6, 4 min"), its steps (done, now, next), a "Right now" box with
   what opencode is doing (its last tool calls and words, the same gist Builds shows: shared/live-feed.js), and Stop,
   Pause or Resume right there. Builds' `tasks` summary card sends the steps, the session and the commands (Builds
   8.7.0, runs/main.js runDetail); "Right now" is read here through the opencode connector's chat.messages while the
   task is open: every 2.5 s while the agent works, once when it is idle.

   panelRun and stepLine are pure (test/run-panel.test.mjs); the rest draws HTML and polls. */
import { pickLive } from '../../../shared/live-feed.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The run the panel leads with: the one that needs you, else one stopped, else one working, else the newest. */
export function panelRun(runs) {
  if (!runs || !runs.length) return null;
  return runs.find(r => r.state === 'gate') || runs.find(r => r.state === 'stuck') || runs.find(r => r.state === 'run') || runs.find(r => r.state === 'starting') || runs[0];
}

/** "4 min", "2 h", "3 d": how long since the run last changed. */
export function since(ms, now = Date.now()) {
  if (!ms) return '';
  const m = Math.max(0, Math.round((now - ms) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
}

const HEAD = { run: 'Agents working', gate: 'Waiting on you', stuck: 'Stopped', idle: 'Waiting', done: 'Agents done', starting: 'Starting' };
/** The panel's one line: {head, where}. where: "Build, 3 of 6, 4 min" (the step it is at, out of how many). */
export function stepLine(r, now = Date.now()) {
  const head = HEAD[r.state] || 'Agents';
  const steps = r.steps || [];
  const i = steps.findIndex(s => s.st !== 'done' && s.st !== 'next');
  const at = i >= 0 ? `${steps[i].n}, ${i + 1} of ${steps.length}` : r.state === 'done' ? `${steps.length ? steps.length + ' of ' + steps.length + ' steps' : ''}` : r.station || '';
  const ago = r.state === 'done' ? '' : since(r.since, now);
  return { head, where: [at, ago].filter(Boolean).join(' · ') };
}

/* ---------- Right now: what opencode is doing in the run's session ---------- */
const feeds = new Map(); // session -> {busy, activity, think, tools, text, at} | {error}
let polling = null;      // {session, busy, ws, onChange}
let pollBusy = false;
async function poll(force) {
  const p = polling;
  if (!p || pollBusy || (typeof document !== 'undefined' && document.hidden) || !p.ws || !p.ws.connectors) return;
  const f = feeds.get(p.session);
  if (f && !force && (Date.now() - f.at < 2400 || (!p.busy && !f.busy))) return;
  pollBusy = true;
  try {
    const next = pickLive(await p.ws.connectors.call('opencode', 'chat.messages', { session: p.session }), { think: 600, text: 600, tools: 5 });
    if (next) feeds.set(p.session, next);
  } catch { feeds.set(p.session, { busy: false, activity: '', think: '', tools: [], text: '', at: Date.now(), error: true }); }
  finally { pollBusy = false; }
  if (polling === p) p.onChange();
}
let timer = null;
/** Watch a session while the task is open (drawer.js calls this on every paint; null stops). */
export function watchRun(r, ws, onChange) {
  const session = r && r.session && r.state !== 'done' ? r.session : '';
  if (!session) { polling = null; if (timer) { clearInterval(timer); timer = null; } return; }
  const same = polling && polling.session === session;
  polling = { session, busy: !!r.busy || r.state === 'run', ws, onChange };
  if (!timer) timer = setInterval(() => poll(false), 2500);
  if (!same) poll(true);
}
export const liveFor = session => feeds.get(session) || null;

function liveHtml(r) {
  if (!r.session || r.state === 'done') return '';
  const f = liveFor(r.session);
  const on = !!r.busy || r.state === 'run' || !!(f && f.busy);
  if (!f) return on ? '<section class="rp-live on" aria-live="polite"><p class="rp-lh"><span class="rp-ldot"></span>Right now</p><p class="soft">Looking…</p></section>' : '';
  if (f.error || (!f.think && !f.tools.length && !f.text)) return '';
  const ago = since(f.at);
  const tools = f.tools.length ? `<ul class="rp-tools">${f.tools.map(t => `<li class="s-${esc(t.status)}"><span class="rp-tst" aria-hidden="true"></span>${esc(t.name)}</li>`).join('')}</ul>` : '';
  const said = !on && f.text ? `<p class="rp-said">${esc(f.text)}</p>` : on && f.think ? `<p class="rp-think">${esc(f.think)}</p>` : '';
  return `<section class="rp-live${on ? ' on' : ''}" aria-live="polite"><p class="rp-lh"><span class="rp-ldot"></span>${on ? 'Right now' : 'Last thing it did'}`
    + `${on && f.activity ? `<span class="rp-act">${esc(f.activity)}</span>` : ''}<span class="rp-ago">${ago === 'just now' ? 'just now' : ago + ' ago'}</span></p>${tools}${said}</section>`;
}

const STEP_WORD = { done: 'Done', now: 'Working now', gate: 'Waiting on you', stuck: 'Stopped', next: '' };
/** The panel for the lead run. `place`: Builds' name in this Workshop ("Agents"). Buttons carry data-d for drawer.js. */
export function runPanelHtml(r, place, now = Date.now(), taskTitle = '') {
  if (!r) return '';
  const { head, where } = stepLine(r, now);
  const steps = r.steps || [];
  const tl = steps.length ? `<ol class="rp-steps" aria-label="Steps">${steps.map(s => `<li class="rp-step ${s.st}"><span class="rp-dot" aria-hidden="true"></span><span class="rp-sn">${esc(s.n)}</span>`
    + `${STEP_WORD[s.st] && s.st !== 'done' ? `<span class="rp-ss">${STEP_WORD[s.st]}</span>` : ''}</li>`).join('')}</ol>` : '';
  const what = r.what && r.state !== 'done' ? `<p class="rp-what">${esc(r.what)}</p>` : '';
  const b = [];
  if (r.state === 'gate') b.push(`<button class="btn primary" data-d="open-builds" data-path="${esc(r.route)}" data-fk="rpanswer">Answer in ${esc(place)}</button>`);
  if (r.session && (r.busy || r.state === 'run')) b.push(`<button class="btn" data-d="run-stop" data-session="${esc(r.session)}" data-fk="rpstop" data-tip="Stops the agent now. Nothing is deleted; Retry in ${esc(place)} runs the step again.">Stop</button>`);
  if (r.pause && r.folder) b.push(`<button class="btn" data-d="run-cmd" data-folder="${esc(r.folder)}" data-cmd="${esc(r.pause)}" data-fk="rppause">Pause</button>`);
  if (r.resume && r.folder) b.push(`<button class="btn" data-d="run-cmd" data-folder="${esc(r.folder)}" data-cmd="${esc(r.resume)}" data-fk="rpresume">Resume</button>`);
  if (r.state !== 'gate' && r.route) b.push(`<button class="lnk" data-d="open-builds" data-path="${esc(r.route)}" data-fk="rpopen">Open in ${esc(place)}</button>`);
  return `<section class="rpanel s-${esc(r.state)}" aria-label="Agent run"><header class="rp-h"><span class="rp-hdot" aria-hidden="true"></span><b>${esc(head)}</b>${where ? `<span class="rp-where">${esc(where)}</span>` : ''}</header>`
    + `${r.title && r.title !== taskTitle ? `<p class="rp-title">${esc(r.title)}</p>` : ''}${tl}${what}${liveHtml(r)}${b.length ? `<div class="rp-acts">${b.join('')}</div>` : ''}</section>`;
}
