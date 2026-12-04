// Finds Workshop on this computer for the plugin's MCP server (workshop-mcp.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** WORKSHOP_REPO if set, else the path in the `workshop` command the installer wrote (<home>/bin/workshop or .cmd). */
export function findWorkshop(env = process.env) {
  if (env.WORKSHOP_REPO) return path.join(env.WORKSHOP_REPO, 'workshop.mjs');
  const home = env.WORKSHOP_HOME || path.join(os.homedir(), '.workshop');
  for (const shim of ['workshop', 'workshop.cmd']) {
    let text;
    try { text = fs.readFileSync(path.join(home, 'bin', shim), 'utf8'); } catch { continue; }
    const m = /"([^"]*workshop\.mjs)"/.exec(text);
    if (m && fs.existsSync(m[1])) return m[1];
  }
  return null;
}
