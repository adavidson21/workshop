/* Workshop: the in-app guide to opencode on your repos (docs/opencode.md has the same steps).

   One guide, shown by Chat (#/chat/guide) and pointed to from Get started. It says how to install opencode and
   Tandem (eng-agents), connect a model, and where each kind of context goes so opencode remembers it between
   sessions: a repo's AGENTS.md, the workspace map, memory, your private preferences and company rules.

   guideHtml(ctx) is pure: ctx = {platform: 'win' | 'mac' | 'linux', workMode, site (the site the installer comes
   from), status: {ready, why}}. It returns {html, copies}; a button with data-guide-copy="<n>" copies copies[n],
   and a button with data-guide-open="<app>" (and data-guide-path) opens that app. test/opencode-guide.test.mjs. */

import { SITE } from './site.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The one-line command that installs (or updates) Workshop with opencode and Tandem on this computer. */
export function installCommand({ platform = 'win', workMode = false, site = SITE.workshop } = {}) {
  const win = platform === 'win';
  if (workMode) return win ? `$env:WORKSHOP_DISPATCH='1'; irm ${site}/install-work.ps1 | iex` : `curl -fsSL ${site}/install-work.sh | WORKSHOP_DISPATCH=1 bash`;
  return win ? `irm ${site}/install.ps1 | iex` : `curl -fsSL ${site}/install.sh | bash`;
}

/** Where things live on this computer, written the way this computer writes paths. */
export function paths(platform = 'win') {
  const win = platform === 'win';
  const p = s => (win ? s.replace(/\//g, '\\') : s);
  return {
    workspace: p('~/work'),
    map: p('~/work/AGENTS.md'),
    repoGuide: p('~/work/<repo>/AGENTS.md'),
    personal: p('~/.config/eng-agents/personal/AGENTS.md'),
    company: p('~/.config/eng-agents/overlay/AGENTS.md'),
    opencodeJson: p('~/.config/opencode/opencode.json')
  };
}

/** A company model in opencode.json: the key comes from an environment variable, never from the file. */
export const COMPANY_PROVIDER = `{
  "provider": {
    "company": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Company AI",
      "options": {
        "baseURL": "https://your-company-endpoint/v1",
        "apiKey": "{env:COMPANY_AI_KEY}"
      },
      "models": {
        "deepseek-chat": { "name": "DeepSeek", "limit": { "context": 65536, "output": 8192 } }
      }
    }
  },
  "model": "company/deepseek-chat"
}`;

/** The steps, in order. Each: {id, title, body (HTML)}. `copy(text)` adds a copy box and returns its HTML. */
export function guideSteps(ctx = {}, copy = t => `<code>${esc(t)}</code>`) {
  const win = ctx.platform === 'win';
  const p = paths(ctx.platform);
  const term = win ? 'PowerShell' : 'Terminal';
  return [
    {
      id: 'install', title: 'Install opencode and Tandem',
      body: `<p>One command installs opencode, Tandem (the eng-agents coding agents) and anything else missing, then connects them to Workshop. No admin rights. Run it in ${term}:</p>` +
        copy(installCommand(ctx)) +
        `<p class="og-fine">${ctx.workMode ? 'Work mode leaves coding agents out until you ask, so this adds them. Only do it if your company allows a coding agent. ' : ''}Running it again updates everything and keeps your settings. It also creates your private preferences file (step 7).</p>`
    },
    {
      id: 'model', title: 'Connect a model',
      body: `<p><b>Your own key</b> (Anthropic, OpenAI, DeepSeek and others): open a new ${term} window and run this, then pick the provider and paste the key. It stays in opencode on this computer.</p>` +
        copy('opencode auth login') +
        `<p><b>Your company's model</b> (for example a company DeepSeek endpoint), on the work computer only. Add a provider to <code>${esc(p.opencodeJson)}</code>. The key is read from an environment variable, so it is never in a file:</p>` +
        `<pre class="og-pre"><code>${esc(COMPANY_PROVIDER)}</code></pre>` +
        (win ? '<p>Save the key in that variable (paste it when asked; it does not show), then restart opencode:</p>' + copy('workshop pat COMPANY_AI_KEY')
          : `<p>Add this line to your shell profile (<code>~/.zshrc</code>) with your key in place of the dots, open a new Terminal, then restart opencode:</p>` + copy("export COMPANY_AI_KEY='...'")) +
        copy('workshop restart --opencode') +
        `<p class="og-fine">Running the model yourself (Ollama, LM Studio)? Set its context window to at least 32K first: see docs/local-models.md.</p>`
    },
    {
      id: 'repos', title: 'Put your repos in the workspace',
      body: `<p>opencode and Workshop work from one folder, <code>${esc(p.workspace)}</code>. Clone each repo you want help with into it:</p>` +
        copy(`git clone <repo url> ${p.workspace}${win ? '\\' : '/'}<repo>`) +
        `<p class="og-fine">Change the folder in Settings, Connections, opencode.</p>`
    },
    {
      id: 'onboard', title: 'Teach opencode each repo',
      body: `<p>opencode forgets everything between sessions. What it should always know about a repo goes in that repo's <code>AGENTS.md</code>, which it reads every time. Draft it once per repo, in a new chat:</p>` +
        copy('/onboard-repo <repo>') +
        `<p>Or click <b>Draft guide</b> beside the repo in Settings, Knowledge, opencode context. Read the draft there and fix anything wrong: a wrong guide gives wrong plans. If the team already committed an <code>AGENTS.md</code>, the draft goes in <code>AGENTS.local.md</code> instead, so theirs is untouched.</p>` +
        `<p><button type="button" class="btn ghost" data-guide-open="settings" data-guide-path="context">Open opencode context</button></p>`
    },
    {
      id: 'map', title: 'Map how your repos fit together',
      body: `<p><code>${esc(p.map)}</code> tells opencode which repo does what, so it picks the right one for a task. Workshop writes it for you from your products, glossary and repos.</p>` +
        `<p><button type="button" class="btn ghost" data-guide-open="settings" data-guide-path="repo-map">Open Repo map</button></p>`
    },
    {
      id: 'memory', title: 'Remember rules as you go',
      body: `<p>When you correct opencode, keep the rule so you only say it once:</p>` +
        copy('/memory <repo> <rule>') + copy('/memory -global <rule>') +
        `<p class="og-fine">The first is for one repo, the second for every repo. Settings, Knowledge, opencode context shows and edits what it remembers.</p>`
    },
    {
      id: 'personal', title: 'Keep your preferences private',
      body: `<p>How you like opencode to work (tone, code style, "ask before adding packages") goes in <code>${esc(p.personal)}</code>. Keep it there, not in the eng-agents repo, which is public. Edit it in Workshop; your next new chat uses it.</p>` +
        `<p><button type="button" class="btn ghost" data-guide-open="settings" data-guide-path="context">Open opencode context</button></p>`
    },
    {
      id: 'company', title: 'Keep company rules on the work computer',
      body: `<p>Rules that name your company, its systems or its code go in <code>${esc(p.company)}</code> on the work computer only, edited on the same page. Keys stay in environment variables (step 2). Neither goes in a repo or on a personal computer.</p>`
    }
  ];
}

/** Where each kind of context goes: [what, where]. */
export function whereThingsGo(platform = 'win') {
  const p = paths(platform);
  return [
    ["One repo's facts (build, test, conventions)", p.repoGuide],
    ['How your repos fit together', p.map],
    ['Rules you teach as you go', '/memory'],
    ['Your preferences', p.personal],
    ['Company rules', `${p.company} (work computer only)`],
    ['Keys', 'Environment variables, as {env:NAME} (work computer only)']
  ];
}

/** The whole guide. Returns {html, copies}. */
export function guideHtml(ctx = {}) {
  const copies = [];
  const copy = text => `<div class="og-code"><code>${esc(text)}</code><button type="button" class="btn ghost og-copy" data-guide-copy="${copies.push(text) - 1}">Copy</button></div>`;
  const st = ctx.status || {};
  const status = st.ready
    ? '<p class="og-status ok">opencode is connected. Skip to step 3 if your repos are not in the workspace yet.</p>'
    : `<p class="og-status">${esc(st.why || 'opencode is not connected yet.')} Start with step 1.</p>`;
  const steps = guideSteps(ctx, copy).map((s, i) => `<li class="og-step" id="og-${s.id}"><h3><span class="og-n">${i + 1}</span>${esc(s.title)}</h3>${s.body}</li>`).join('');
  const table = whereThingsGo(ctx.platform).map(([what, where]) => `<tr><td>${esc(what)}</td><td><code>${esc(where)}</code></td></tr>`).join('');
  const html = `<article class="og">` +
    `<p class="og-lead">Set up opencode once, then teach it your repos so it remembers them in every session. Workshop shows and edits everything it remembers in Settings, Knowledge, opencode context.</p>${status}` +
    `<ol class="og-steps">${steps}</ol>` +
    `<h3 class="og-h">Where things go</h3><table class="og-table"><thead><tr><th>What</th><th>Where</th></tr></thead><tbody>${table}</tbody></table>` +
    `<h3 class="og-h">Then use it</h3>` +
    `<p>Ask questions about your code in a new chat. To build something, run <code>/start new &lt;what you want&gt;</code> and follow the next command it prints. Lost? <code>/status</code>.</p>` +
    `<p class="og-fine">Prefer a terminal? Run <code>opencode</code> from <code>${esc(paths(ctx.platform).workspace)}</code>: same agents, same files.</p>` +
    `</article>`;
  return { html, copies };
}

/** 'win', 'mac' or 'linux' from a navigator-like object. */
export function platformOf(nav = (typeof navigator !== 'undefined' ? navigator : {})) {
  const s = `${nav.userAgentData && nav.userAgentData.platform || ''} ${nav.platform || ''} ${nav.userAgent || ''}`;
  return /win/i.test(s) ? 'win' : /mac|iphone|ipad/i.test(s) ? 'mac' : 'linux';
}
