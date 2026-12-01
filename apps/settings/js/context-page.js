/* Settings, Knowledge, opencode context (docs/opencode.md, Workshop manages the context; Settings 7.16.0).

   opencode forgets everything between sessions: it only knows what is in files it loads each time. This page shows
   those files and lets you edit them, so nobody hand-edits files: your preferences, company rules, rules for every
   repo (/memory -global), the repo map (its own tab) and each repo's guide, with Draft guide (/onboard-repo) for a
   repo that has none. Everything goes through the opencode connector (context.list, context.read, context.write,
   repo.guide); the files stay where Tandem reads them. contextRows() and repoRows() are pure (test/context-page.test.mjs). */

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const errText = e => (e && e.message) || String(e);
const OC = 'opencode';

// What each layer is for, in a line.
const WHY = {
  personal: 'How you like opencode to work: tone, code style, what to ask first. Private to this computer.',
  company: 'Rules that name your company, its systems or its code. Work computer only.',
  memory: 'Rules /memory -global saved, used in every repo. Add your own here too.'
};
// Starters for a file that does not exist yet. Text inside <!-- --> is not sent to the model.
export const STARTER = {
  personal: '<!-- Your preferences. Short bullets under headings, for example: -->\n## How to talk to me\n- \n\n## Code\n- \n',
  company: '<!-- Company rules: names, systems, conventions. Keys never go here: use environment variables. -->\n## Company\n- \n',
  memory: '',
  guide: '# <repo>\n\nStack: \n\n## Purpose\n\n\n## Build and test\n\n\n## Remembered\n\n'
};

/** The layer rows: [{id, label, why, path, exists, rules}] from context.list. */
export function contextRows(list) {
  return (list && Array.isArray(list.layers) ? list.layers : []).map(l => ({ ...l, why: WHY[l.id] || '' }));
}

/** The repo rows, sorted, with what to offer: edit a guide, or draft one. */
export function repoRows(list) {
  return (list && Array.isArray(list.repos) ? list.repos : []).slice().sort((a, b) => a.folder.localeCompare(b.folder))
    .map(r => ({ ...r, action: r.guide ? 'edit' : 'draft' }));
}

/** A file's summary on its row. */
export function summary(row) {
  if (!row.exists) return 'Not created yet';
  return row.rules ? `${row.rules} rule${row.rules === 1 ? '' : 's'}` : 'No rules yet';
}

export async function mountContext({ ws, toast, el, openGuide = () => {} }) {
  let list = null, why = '';
  let editing = null; // {id, repo, text, path, busy}
  el.insertAdjacentHTML('beforeend', `<section class="card" id="context-card"><h2>What opencode remembers</h2>
    <p class="sub">opencode forgets everything between sessions. It loads these files in every chat, so this is where it remembers. Saving here takes effect in your next new chat.</p><div class="cx-body"></div></section>
    <section class="card" id="context-repos-card"><h2>Repo guides</h2>
    <p class="sub">Each repo's AGENTS.md: what the repo is, how to build and test it, and the rules /memory saved for it.</p><div class="cx-repos"></div></section>`);
  const body = el.querySelector('.cx-body'), reposEl = el.querySelector('.cx-repos');

  async function load() {
    if (ws.backend !== 'agent') { why = 'agent'; list = null; return paint(); }
    try { list = await ws.connectors.call(OC, 'context.list'); why = ''; }
    catch (e) { list = null; why = errText(e); }
    paint();
  }

  function editorHtml(key) {
    if (!editing || editing.key !== key) return '';
    return `<form class="cx-edit" data-cx-form><p class="cfg-help mono">${esc(editing.path || '')}</p>
      <textarea class="cfg-input mono" rows="14" spellcheck="false" data-keep="cx-text" aria-label="Edit ${esc(key)}">${esc(editing.text)}</textarea>
      <div class="acts left"><span class="msg" aria-live="polite"></span><button class="btn ghost" type="button" data-cx-cancel>Cancel</button><button class="btn primary"${editing.busy ? ' disabled' : ''}>${editing.busy ? 'Saving...' : 'Save'}</button></div></form>`;
  }

  function paint() {
    if (!list) {
      const msg = why === 'agent' ? 'These files are on your computer, so this needs Workshop on this computer.'
        : `opencode is not set up here yet. <a href="#" class="lnk" data-cx-guide>Open the guide</a> to install it.${why ? ` <span class="dim">(${esc(why)})</span>` : ''}`;
      body.innerHTML = `<p class="sub">${msg}</p>`; reposEl.innerHTML = '';
      return;
    }
    const tandem = list.tandem ? '' : '<p class="sub">Tandem is not installed in opencode on this computer, so your preferences and company rules are saved but not loaded yet. <a href="#" class="lnk" data-cx-guide>Open the guide</a> to install it.</p>';
    const rows = contextRows(list).map(r => `<li class="cx-row"><div class="cx-main"><b>${esc(r.label)}</b> <span class="dim">${esc(summary(r))}</span><p class="cfg-help">${esc(r.why)}</p></div>
      <div class="cx-acts"><button class="btn" data-cx-open="${esc(r.id)}">${r.exists ? 'Edit' : 'Create'}</button></div>${editorHtml(r.id)}</li>`).join('');
    const map = list.map ? `<li class="cx-row"><div class="cx-main"><b>How your repos fit together</b> <span class="dim mono">${esc(list.map)}</span><p class="cfg-help">The repo map. Workshop writes it from your products, glossary and repos.</p></div>
      <div class="cx-acts"><a href="#" class="btn" data-goto-page="repo-map">Open Repo map</a></div></li>` : '';
    body.innerHTML = `${tandem}<ul class="cx-list">${rows}${map}</ul>`;
    const repos = repoRows(list);
    reposEl.innerHTML = !list.workspace ? '<p class="sub">Set the workspace folder in <a href="#" class="lnk" data-goto-page="agents">opencode settings</a> to see your repos.</p>'
      : !repos.length ? '<p class="sub">No repos in the workspace yet. Add one on <a href="#" class="lnk" data-goto-page="repos">Repos</a>.</p>'
      : `<ul class="cx-list">${repos.map(r => `<li class="cx-row"><div class="cx-main"><b class="mono">${esc(r.folder)}</b> <span class="dim">${r.guide ? `${esc(r.guide)}${r.remembered ? `, ${r.remembered} remembered rule${r.remembered === 1 ? '' : 's'}` : ''}` : 'No guide yet'}</span></div>
        <div class="cx-acts">${r.action === 'edit' ? `<button class="btn" data-cx-guide-edit="${esc(r.folder)}">Edit</button>` : `<button class="btn primary" data-cx-draft="${esc(r.folder)}" title="opencode reads the repo and drafts its guide for you to check (/onboard-repo)">Draft guide</button>`}</div>${editorHtml('guide:' + r.folder)}</li>`).join('')}</ul>`;
    const box = el.querySelector('[data-keep="cx-text"]');
    if (box && editing && !editing.focused) { editing.focused = true; box.focus(); }
  }

  async function open(id, repo) {
    const key = id === 'guide' ? 'guide:' + repo : id;
    try {
      const r = await ws.connectors.call(OC, 'context.read', repo ? { id, repo } : { id });
      const text = r.exists ? r.text : (STARTER[id] || '').replace('<repo>', repo || '');
      editing = { key, id, repo, text, path: r.path, busy: false };
    } catch (e) { toast(errText(e), 'error'); return; }
    paint();
  }

  async function save(form) {
    const text = form.querySelector('textarea').value;
    editing.text = text; editing.busy = true; paint();
    try {
      const r = await ws.connectors.call(OC, 'context.write', { id: editing.id, ...(editing.repo ? { repo: editing.repo } : {}), text }, { confirm: true });
      const layer = editing.id === 'personal' || editing.id === 'company';
      toast(layer && !r.applied ? 'Saved. Install Tandem to load it (see the guide).' : 'Saved. Your next new chat uses it.');
      editing = null;
      await load();
    } catch (e) { editing.busy = false; paint(); toast(errText(e), 'error'); }
  }

  el.addEventListener('click', async e => {
    const t = e.target.closest('button,a');
    if (!t || !el.contains(t)) return;
    if (t.matches('[data-cx-guide]')) { e.preventDefault(); openGuide(); return; }
    if (t.matches('[data-cx-open]')) { open(t.dataset.cxOpen); return; }
    if (t.matches('[data-cx-guide-edit]')) { open('guide', t.dataset.cxGuideEdit); return; }
    if (t.matches('[data-cx-cancel]')) { editing = null; paint(); return; }
    if (t.matches('[data-cx-draft]')) {
      t.disabled = true;
      try {
        await ws.connectors.call(OC, 'repo.guide', { repo: t.dataset.cxDraft }, { confirm: true });
        toast(`opencode is drafting the guide for ${t.dataset.cxDraft}. Check it here when it is done.`);
      } catch (err) { toast(errText(err), 'error'); t.disabled = false; }
    }
  });
  el.addEventListener('submit', e => { if (e.target.matches('[data-cx-form]')) { e.preventDefault(); save(e.target); } });

  await load();
  return { refresh: load };
}
