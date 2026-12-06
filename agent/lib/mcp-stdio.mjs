// `workshop mcp serve` (docs/manager-mcp.md): Workshop's manager tools as a local MCP server over stdio, for Claude
// desktop and Claude Code. One JSON-RPC message per line in, one per line out (the MCP stdio transport). Nothing
// is written to stdout except protocol messages; problems go to stderr. Reads the access switches on every call,
// so `workshop mcp access` takes effect without a restart.
import readline from 'node:readline';
import { allowedTools, clientLabel, readAccess, runLogged, ToolError } from './manager-tools.mjs';

export const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export const INSTRUCTIONS = [
  "Workshop is the manager's own private record on this computer: tasks, people and 1:1 notes, receipts, goals, roadmaps, notes and the product knowledge base.",
  'Start with brief for what needs the manager today. Use person and one_on_one_notes to prep a 1:1, tasks_list with view done for status updates, knowledge for product facts.',
  'Writes (task_add, task_done, note_append, receipt_log) change only local files and show in Workshop at once. Only write when the manager asked for it.',
  'Never rate, rank or compare people. Quote dates and names exactly as Workshop gives them.'
].join(' ');

const text = (obj, isError = false) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 1) }], isError });

/** One JSON-RPC message in, its answer out (null for a notification). deps: {store, files, home, version, activity?}. */
export async function answer(m, deps) {
  if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0' || typeof m.method !== 'string') {
    return { jsonrpc: '2.0', id: m && m.id !== undefined ? m.id : null, error: { code: -32600, message: 'Not a JSON-RPC 2.0 request.' } };
  }
  if (m.id === undefined) return null;
  const ok = result => ({ jsonrpc: '2.0', id: m.id, result });
  switch (m.method) {
    case 'initialize': {
      const want = m.params && m.params.protocolVersion;
      const info = m.params && m.params.clientInfo;
      deps.client = clientLabel(info && (info.title || info.name)); // named in the activity log (Needs you, Claude today)
      return ok({
        protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'workshop', title: 'Workshop', version: deps.version },
        instructions: INSTRUCTIONS
      });
    }
    case 'ping': return ok({});
    case 'tools/list': {
      const tools = allowedTools(readAccess(deps.home)).map(t => ({
        name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
        annotations: { title: t.title, readOnlyHint: !t.write, destructiveHint: false, openWorldHint: false }
      }));
      return ok({ tools });
    }
    case 'tools/call': {
      const p = m.params || {};
      if (typeof p.name !== 'string') return { jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'tools/call needs a name.' } };
      return ok(await callTool(p.name, p.arguments, deps));
    }
    default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `Workshop does not support ${m.method}.` } };
  }
}

/** Run a manager tool and turn the answer, or the reason it failed, into an MCP tool result. */
export async function callTool(name, args, deps) {
  try {
    return text(await runLogged(name, args && typeof args === 'object' ? args : {}, { ...deps, access: readAccess(deps.home) }));
  } catch (e) {
    if (e instanceof ToolError) return text(e.message, true);
    return text(e && e.message ? `Workshop could not do that: ${e.message}` : 'Workshop could not do that.', true);
  }
}

/** Serve on stdin and stdout until stdin closes. */
export function serveStdio(deps, { input = process.stdin, output = process.stdout, errors = process.stderr } = {}) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let chain = Promise.resolve();
  const send = obj => output.write(`${JSON.stringify(obj)}\n`);
  rl.on('line', line => {
    if (!line.trim()) return;
    chain = chain.then(async () => {
      let m;
      try { m = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not valid JSON.' } }); return; }
      try {
        if (Array.isArray(m)) { const out = (await Promise.all(m.map(x => answer(x, deps)))).filter(Boolean); if (out.length) send(out); return; }
        const r = await answer(m, deps);
        if (r) send(r);
      } catch (e) { errors.write(`workshop mcp: ${e && e.stack || e}\n`); }
    });
  });
  return new Promise(resolve => rl.on('close', () => chain.then(resolve)));
}
