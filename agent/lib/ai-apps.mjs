// Connecting AI apps to Workshop's manager tools (docs/manager-mcp.md, Connected AI): Claude desktop's config,
// opencode's skills folder, and what each looks like now. Used by `workshop mcp setup` and by the agent's
// /api/ai (Settings, Connected AI), so the button and the command do the same thing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJsonAtomic } from './fsutil.mjs';
import { SITE } from '../../shared/site.js';

/** The Workshop checkout (the folder with workshop.mjs). */
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const userHome = env => env.HOME || env.USERPROFILE || os.homedir();

/** Where Claude desktop keeps its MCP servers, per platform. */
export function claudeDesktopConfig(env = process.env, platform = process.platform) {
  const home = userHome(env);
  const P = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'darwin') return P.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  if (platform === 'win32') return P.join(env.APPDATA || P.join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  return P.join(env.XDG_CONFIG_HOME || P.join(home, '.config'), 'Claude', 'claude_desktop_config.json');
}

/** opencode's skills folder. */
export const opencodeSkillsDir = (env = process.env) => path.join(env.XDG_CONFIG_HOME || path.join(userHome(env), '.config'), 'opencode', 'skills');

/** The command that starts the server, with full paths (desktop apps do not see the shell's PATH). */
export function serveCommand(env = process.env, repo = REPO) {
  return { command: process.execPath, args: [path.join(repo, 'workshop.mjs'), 'mcp', 'serve'], ...(env.WORKSHOP_HOME ? { env: { WORKSHOP_HOME: env.WORKSHOP_HOME } } : {}) };
}

/** Add (or update) the "workshop" server in Claude desktop's config, keeping everything else. Returns the file. */
export async function addToClaudeDesktop(file, server) {
  let cfg = {};
  if (fs.existsSync(file)) {
    try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(`${file} is not valid JSON, so Workshop left it alone. Fix it, then run this again.`); }
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`${file} is not a JSON object, so Workshop left it alone.`);
  }
  if (cfg.mcpServers !== undefined && (typeof cfg.mcpServers !== 'object' || Array.isArray(cfg.mcpServers))) throw new Error(`"mcpServers" in ${file} is not an object, so Workshop left it alone.`);
  cfg.mcpServers = { ...(cfg.mcpServers || {}), workshop: server };
  await writeJsonAtomic(file, cfg);
  return file;
}

/** The plugin's skill names (plugin/skills/<name>/SKILL.md). */
export function skillNames(from = path.join(REPO, 'plugin', 'skills')) {
  try { return fs.readdirSync(from).filter(n => fs.existsSync(path.join(from, n, 'SKILL.md'))).sort(); } catch { return []; }
}

/** Copy the plugin's skills into opencode's skills folder as workshop-<name>. Returns the folders written. */
export function copySkillsTo(dir, from = path.join(REPO, 'plugin', 'skills')) {
  const out = [];
  for (const name of skillNames(from)) {
    const dest = path.join(dir, `workshop-${name}`);
    fs.mkdirSync(dest, { recursive: true });
    fs.writeFileSync(path.join(dest, 'SKILL.md'), fs.readFileSync(path.join(from, name, 'SKILL.md'), 'utf8').replace(/^name: (.+)$/m, `name: workshop-$1`));
    out.push(dest);
  }
  return out;
}

/**
 * Each AI app and whether Workshop is connected to it, for Settings, Connected AI. Never throws.
 *   claudeDesktop: {installed, connected, file, problem?}   installed: its config folder exists
 *   claudeCode:    {commands}                                 the plugin is installed from inside Claude Code
 *   opencode:      {installed, skills: [names copied], missing: [names not copied], dir}
 */
export function aiAppsStatus({ env = process.env, platform = process.platform, desktopFile, skillsDir, repo = REPO } = {}) {
  const file = desktopFile || claudeDesktopConfig(env, platform);
  const desk = { installed: fs.existsSync(path.dirname(file)), connected: false, file };
  if (fs.existsSync(file)) {
    try { const cfg = JSON.parse(fs.readFileSync(file, 'utf8')); desk.connected = !!(cfg && cfg.mcpServers && cfg.mcpServers.workshop); } catch { desk.problem = `${file} is not valid JSON.`; }
  }
  const dir = skillsDir || opencodeSkillsDir(env);
  const names = skillNames(path.join(repo, 'plugin', 'skills'));
  const have = names.filter(n => fs.existsSync(path.join(dir, `workshop-${n}`, 'SKILL.md')));
  return {
    claudeDesktop: desk,
    claudeCode: { commands: [`/plugin marketplace add ${SITE.repos.workshop}`, '/plugin install workshop@workshop'] },
    opencode: { installed: fs.existsSync(path.dirname(dir)), dir, skills: have, missing: names.filter(n => !have.includes(n)) }
  };
}
