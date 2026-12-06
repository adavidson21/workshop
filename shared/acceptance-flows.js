/* Acceptance flows (eng-agents Core 4.28.0): the flows a manager checks by hand before a release, kept in each product
   note's "## Acceptance flows" section, one line each:
     - FLOW-<n>: <name>. Given <state>, when <action>, then <what a person sees>. Pages: <path>, <path>
   Tandem turns each into an end-to-end test titled [FLOW-<n>] (/cover), runs them on every build and on teammates'
   PRs (/pr-review run), and reports pass, flaky or fail per flow. Ship check (Builds) and the validation_status MCP
   tool read the same lines. eng-agents parses them in core/scripts/notes/ProductNotes.ps1 (Get-AcceptanceFlows):
   keep the two in step. Pure: works in the browser and in Node. */

export const SECTION = 'Acceptance flows';
const HEAD = /^##\s+(.+?)\s*#*\s*$/;
const LINE = /^\s*[-*]\s+(FLOW-\d+)\s*[:.]\s*(.+?)\s*$/i;
// Set-ProductNote.ps1 adds "(2026-12-06, the engineer)" and flags add "(check: ...)": not part of the flow.
const STAMP = /(\s*\((\d{4}-\d\d-\d\d|check:)[^)]*\))+\s*$/;

/** The flows in a note's text: [{id, n, name, steps, pages}], in the note's order. */
export function parseFlows(text) {
  const out = [];
  let inside = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    const h = HEAD.exec(line);
    if (h) { inside = h[1].trim().toLowerCase() === SECTION.toLowerCase(); continue; }
    if (!inside) continue;
    const m = LINE.exec(line);
    if (!m) continue;
    let rest = m[2].replace(STAMP, '');
    let pages = [];
    const p = /^(.*?)\s*Pages:\s*(.+)$/i.exec(rest);
    if (p) { rest = p[1].trim(); pages = p[2].split(',').map(x => x.trim().replace(/^`|`$/g, '').replace(/\.$/, '')).filter(Boolean); }
    let name = rest, steps = '';
    const s = /^(.*?)[.:]\s+(given\b.*)$/i.exec(rest);
    if (s) { name = s[1].trim(); steps = s[2].trim(); }
    const id = m[1].toUpperCase();
    out.push({ id, n: Number(id.slice(5)), name: name.replace(/\.$/, ''), steps, pages });
  }
  return out;
}

/** One flow as its note line (without the "- "). */
export function flowLine(f) {
  const name = String(f.name || '').trim().replace(/\.$/, '') || 'Untitled flow';
  let steps = String(f.steps || '').trim();
  if (steps && !/[.!?]$/.test(steps)) steps += '.';
  const pages = (f.pages || []).map(x => String(x).trim()).filter(Boolean);
  return `${f.id}: ${name}.${steps ? ' ' + steps : ''}${pages.length ? ' Pages: ' + pages.join(', ') : ''}`;
}

/** The next free id: one more than the highest ever in the list (ids are never reused). */
export function nextId(flows) {
  return `FLOW-${(flows || []).reduce((m, f) => Math.max(m, Number(f.n) || Number(String(f.id || '').slice(5)) || 0), 0) + 1}`;
}

/**
 * Turn one sentence into a flow: "Refund with a reason: given a paid order, when ... then ..." or just
 * "given ..., when ..., then ...". The name is the part before the first colon or "given", else the first words.
 */
export function flowFromSentence(text, flows = []) {
  let t = String(text || '').trim().replace(/\s+/g, ' ');
  if (!t) return null;
  let pages = [];
  const p = /^(.*?)\s*Pages?:\s*(.+)$/i.exec(t);
  if (p) { t = p[1].trim(); pages = p[2].split(',').map(x => x.trim()).filter(Boolean); }
  let name = '', steps = t;
  const g = /^(.*?)[:.\-]?\s*\b(given\b.*)$/i.exec(t);
  if (g && g[1].trim()) { name = g[1].trim().replace(/[:.\-]+$/, ''); steps = g[2]; }
  else if (!g) { const c = /^([^:]{3,80}):\s*(.+)$/.exec(t); if (c) { name = c[1].trim(); steps = c[2]; } }
  if (!name) name = steps.replace(/^given\s+/i, '').split(/[,.]/)[0].split(' ').slice(0, 6).join(' ');
  name = name.charAt(0).toUpperCase() + name.slice(1);
  steps = steps.charAt(0).toUpperCase() + steps.slice(1);
  const id = nextId(flows);
  return { id, n: Number(id.slice(5)), name, steps, pages };
}

/**
 * The note's text with its Acceptance flows section replaced by these flows. Adds the section after Business rules
 * (or at the end) when the note has none. Everything else in the note stays as it was.
 */
export function setFlows(text, flows) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const body = flows.map(f => `- ${flowLine(f)}`);
  let start = -1;
  for (let i = 0; i < lines.length; i++) { const h = HEAD.exec(lines[i]); if (h && h[1].trim().toLowerCase() === SECTION.toLowerCase()) { start = i; break; } }
  if (start >= 0) {
    let end = start + 1;
    while (end < lines.length && !/^#{1,2}\s/.test(lines[end])) end++;
    // Keep any prose under the heading that is not a flow line (an intro sentence the person wrote).
    const keep = lines.slice(start + 1, end).filter(l => l.trim() && !LINE.test(l));
    const block = ['', ...keep, ...(keep.length ? [''] : []), ...body, ''];
    return [...lines.slice(0, start + 1), ...block, ...lines.slice(end)].join('\n').replace(/\n{3,}/g, '\n\n');
  }
  let at = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const h = HEAD.exec(lines[i]);
    if (h && h[1].trim().toLowerCase() === 'business rules') {
      at = i + 1;
      while (at < lines.length && !/^#{1,2}\s/.test(lines[at])) at++;
      break;
    }
  }
  const block = [`## ${SECTION}`, '', ...body, ''];
  const before = lines.slice(0, at);
  while (before.length && !before[before.length - 1].trim()) before.pop();
  return [...before, '', ...block, ...lines.slice(at)].join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n*$/, '\n');
}
