/* Settings, Connected AI (docs/manager-mcp.md, Connected AI): connect Claude desktop, Claude Code and opencode to
   Workshop's manager tools, choose what they may use, and see what they did lately. The buttons do what
   `workshop mcp setup` and `workshop mcp access` do. Pure HTML builders for test/ai-page.test.mjs. */

export const AREA_INFO = [
  ['tasks', 'Tasks', 'Your tasks, today\'s picks, what you handed off and what got done.'],
  ['notes', 'Notes', 'Search and read your notes; the daily note.'],
  ['roadmaps', 'Roadmaps', 'Roadmaps, their goals, lanes and items.'],
  ['knowledge', 'Knowledge', 'Products, glossary and the people directory (names, roles, what they own).'],
  ['people', 'People', '1:1 notes, receipts and goals, for 1:1 prep. Concerns never leave People.'],
  ['writes', 'Changes', 'Add and finish tasks, add to notes, log receipts. Only local files change.']
];

const when = iso => {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d)) return '';
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

/** The three apps, each with its state and the one thing to do. */
export function appsHtml(apps, esc, { local = true } = {}) {
  const d = apps.claudeDesktop || {}, oc = apps.opencode || {}, cc = apps.claudeCode || { commands: [] };
  const state = (on, text) => `<span class="ai-state" data-on="${on ? 'yes' : 'no'}">${esc(text)}</span>`;
  const btn = (app, label) => (local ? `<button type="button" class="btn${label === 'Connect' ? ' primary' : ''}" data-ai-connect="${app}">${label}</button>` : '');
  const deskState = d.connected ? state(true, 'Connected') : d.problem ? state(false, 'Needs a fix') : d.installed ? state(false, 'Not connected') : state(false, 'Not installed');
  return `<ul class="cx-list ai-apps">
    <li class="cx-row" data-ai-app="claude-desktop"><div class="cx-main"><b>Claude desktop</b> ${deskState}
      <div class="cx-meta">${d.connected ? 'Ask things like "prep my 1:1 with Sam" or "draft my weekly status". Reopen Claude desktop after a change.' : d.problem ? esc(d.problem) : d.installed ? 'Adds Workshop to Claude desktop\'s MCP servers. Then quit and reopen Claude desktop.' : 'Install Claude desktop, then come back and connect it.'}</div></div>
      <div class="acts">${d.installed && !d.problem ? btn('claude-desktop', d.connected ? 'Connect again' : 'Connect') : ''}</div></li>
    <li class="cx-row" data-ai-app="claude-code"><div class="cx-main"><b>Claude Code</b> ${state(false, 'Run in Claude Code')}
      <div class="cx-meta">Claude Code installs plugins itself. Type these in Claude Code to get the tools and the 1:1 prep, weekly status and standup skills:</div>
      <pre class="ai-cmds">${cc.commands.map(esc).join('\n')}</pre></div>
      <div class="acts"><button type="button" class="btn" data-ai-copy>Copy</button></div></li>
    <li class="cx-row" data-ai-app="opencode"><div class="cx-main"><b>opencode</b> ${oc.skills && oc.skills.length && !(oc.missing || []).length ? state(true, 'Connected') : oc.installed ? state(false, 'Skills missing') : state(false, 'Not installed')}
      <div class="cx-meta">Its tools come from Workshop already (eng-agents' installer). ${oc.installed ? ((oc.missing || []).length ? `Skills to copy: ${esc(oc.missing.join(', '))}.` : 'The skills are in its skills folder.') : 'Install opencode to use it.'}</div></div>
      <div class="acts">${oc.installed ? btn('opencode', (oc.missing || []).length ? 'Connect' : 'Copy again') : ''}</div></li>
  </ul>`;
}

/** The switches: what AI apps may use. */
export function areasHtml(areas, esc, { local = true } = {}) {
  return `<ul class="cx-list ai-areas">${AREA_INFO.map(([id, label, what]) => `<li class="cx-row${areas[id] ? '' : ' off'}"><div class="cx-main"><b>${esc(label)}</b><div class="cx-meta">${esc(what)}</div></div>
    <label class="ai-switch"><input type="checkbox" class="toggle" role="switch" data-ai-area="${id}" aria-label="${esc(label)} for AI apps"${areas[id] ? ' checked' : ''}${local ? '' : ' disabled'}></label></li>`).join('')}</ul>
    ${local ? '' : '<p class="sub">Change these from Workshop on this computer.</p>'}`;
}

/** What AI apps did lately, newest first. */
export function recentHtml(lines, esc) {
  if (!lines || !lines.length) return '<p class="sub">Nothing yet. When Claude or opencode uses Workshop, each read and change shows here and in Needs you.</p>';
  return `<ul class="cf-done ai-recent">${lines.slice(0, 25).map(e => `<li${e.ok === false ? ' class="warn"' : ''}><span class="ai-when">${esc(when(e.at))}</span> <b>${esc(e.client || 'An AI app')}</b> ${esc(e.summary || e.action)}${e.kind === 'write' ? ' <span class="ai-tag">change</span>' : ''}${e.ok === false ? ` <span class="warn">(${esc(e.error || 'failed')})</span>` : ''}</li>`).join('')}</ul>`;
}

export function mountAi({ ws, card, esc, toast, errText, local }) {
  const apps = card('AI apps', 'Claude and opencode do the talking; Workshop is the record they read. Connect an app once and it can use your tasks, notes, roadmaps and more.', 'ai', 10);
  const appsBox = apps.appendChild(document.createElement('div'));
  const areas = card('What they may use', 'Takes effect on the next question, no restart. People is off until you turn it on.', 'ai', 20);
  const areasBox = areas.appendChild(document.createElement('div'));
  const recent = card('Lately', 'What AI apps read and changed in Workshop, from the activity log on this computer.', 'ai', 30);
  const recentBox = recent.appendChild(document.createElement('div'));
  let view = null;
  const draw = () => {
    appsBox.innerHTML = appsHtml(view.apps, esc, { local });
    areasBox.innerHTML = areasHtml(view.areas, esc, { local });
    recentBox.innerHTML = recentHtml(view.recent, esc);
  };
  const fail = e => { appsBox.innerHTML = `<p class="err">${esc(errText(e))}</p>`; };
  async function load() { try { view = await ws.ai.get(); draw(); } catch (e) { fail(e); } }

  appsBox.addEventListener('click', async e => {
    const b = e.target.closest('[data-ai-connect]');
    const copy = e.target.closest('[data-ai-copy]');
    if (copy) {
      const text = view ? view.apps.claudeCode.commands.join('\n') : '';
      try { await navigator.clipboard.writeText(text); toast('Copied. Paste it in Claude Code.', 'success'); } catch { toast('Select the commands and copy them.', 'warn'); }
      return;
    }
    if (!b) return;
    b.disabled = true;
    try { view = await ws.ai.connect(b.dataset.aiConnect); draw(); toast(view.message || 'Connected.', 'success'); } catch (err) { toast(errText(err), 'error'); b.disabled = false; }
  });
  areasBox.addEventListener('change', async e => {
    const t = e.target.closest('[data-ai-area]');
    if (!t) return;
    const area = t.dataset.aiArea, on = t.checked;
    try {
      view = await ws.ai.access(area, on); draw();
      const label = (AREA_INFO.find(a => a[0] === area) || [])[1] || area;
      toast(`${label} is ${on ? 'on' : 'off'} for AI apps.`, 'success');
    } catch (err) { t.checked = !on; toast(errText(err), 'error'); }
  });
  ws.ai.on(() => load());
  load();
  return { reload: load };
}
