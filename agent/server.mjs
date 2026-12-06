// The Workshop agent: one local process that serves the UI, stores app data in the data folder and hosts
// connectors.
// Implements docs/agent-api.md (api: 1). Node standard library only. It never makes an outbound request
// itself; only connectors do, to hosts from their own config.
//
// Use it from code:  const agent = await createAgent({ home }); ... await agent.stop();
// Run it:            node agent/start.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { VERSION } from './version.mjs';
import { SITE } from '../shared/site.js';
import { SchemaSet } from './lib/schema.mjs';
import { HttpError, MB, fail, sendJson, sendHtml, sendText, readJsonBody, drain, parseCookies, escapeHtml } from './lib/http.mjs';
import { removeTmpFiles, KeyedLock } from './lib/fsutil.mjs';
import { homePaths, loadConfig, saveConfig, loadToken } from './lib/home.mjs';
import { createLogger, stripToken } from './lib/log.mjs';
import { Store } from './lib/store.mjs';
import { Files } from './lib/files.mjs';
import { Tracker, FolderWatch } from './lib/watch.mjs';
import { rawApiSegments, decodeSegment, appId, collectionName, folderName, filePath, DataRoot } from './lib/datapath.mjs';
import { defaultDataDir, dataDirProblem, prepareDataDir, removeDataTmpFiles, moveOldData, looseDataDir, cleanScratch, SCRATCH_DAYS, moveOldFolders, renameSavedIds } from './lib/datadir.mjs';
import { OLD_FOLDERS } from '../shared/app-folders.js';
import { writeReadme, makeReadableCopy } from './lib/readable.mjs';
import { storageReport, sizeOf } from './lib/storage.mjs';
import { ResetTickets, expectedPhrase, resetTargets, listFiles, writeZip, readZip, backupPath, readmeText, deleteTargets } from './lib/reset.mjs';
import { EventHub } from './lib/events.mjs';
import { ConnectorHost } from './lib/connectors.mjs';
import { LOCAL_PAGE, serveStatic } from './lib/static.mjs';
import { PinnedSite, uiDirOf } from './lib/pinned.mjs';
import { appSwitches, readOff, writeOff, readAreasOff, writeAreasOff, pinApps, readBuild } from './lib/apps.mjs';
import { applyStartAtLogin, startAtLoginStatus } from './lib/login.mjs';
import { liveEnv } from './lib/userenv.mjs';
import { secretReader } from './lib/secrets.mjs';
import { storedEnv } from './lib/stored-env.mjs';
import { credentials } from './lib/credentials.mjs';
import { Approvals } from './lib/approvals.mjs';
import { Activity } from './lib/activity.mjs';
import { Routines } from './lib/routines.mjs';
import { PrWatch } from './lib/pr-watch.mjs';
import { handleMcp } from './lib/mcp-server.mjs';
import { shipCheck, saveFlows, startRelease, updateRelease, markSeen } from './lib/ship-check.mjs';
import { AREAS, readAccess, writeAccess } from './lib/manager-tools.mjs';
import { addToClaudeDesktop, aiAppsStatus, copySkillsTo, serveCommand } from './lib/ai-apps.mjs';
import { openUpdateTerminal, updateArgv } from './lib/terminal.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const MTIME_QUERY = /^[0-9]{1,16}$/;
const ACTION = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$/;
const CLIENT = /^[A-Za-z0-9_-]{1,64}$/;
const API_PREFLIGHT = {
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE',
  'Access-Control-Allow-Headers': 'Content-Type, X-Workshop-Token, X-Workshop-Client',
  'Access-Control-Allow-Private-Network': 'true',
  'Access-Control-Max-Age': '600'
};

const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Start the agent.
 * @param {object} o
 * @param {string} o.home              the Workshop home folder (see lib/home.mjs resolveHome)
 * @param {string} [o.root]            folder with shell/, shared/, icons/, index.html (default: this repo)
 * @param {string} [o.appsDir]         default <root>/apps
 * @param {string} [o.connectorsDir]   default <root>/connectors
 * @param {object} [o.aiApps]          Connected AI paths for tests: {env, desktopFile, skillsDir} (lib/ai-apps.mjs)
 * @param {object} [o.env]             environment variables connectors may read (default process.env, plus
 *                                     saved user variables read live on Windows: lib/userenv.mjs)
 * @param {number} [o.port]            listen here instead of config.json's port (0 picks a free port)
 * @param {string} [o.dataDir]         use this data folder for this run instead of config.json's dataDir (absolute).
 *                                     config.json is not changed. For tests, so they never touch ~/Workshop.
 * @param {boolean} [o.echoLog]        also print log lines to the console
 * @param {boolean} [o.manageStartup]  write and remove the OS start-at-login launcher to match the flag (the
 *                                     real launcher, agent/start.mjs, sets this). Off by default so a test
 *                                     calling createAgent never touches the computer's real login folder.
 * @param {string} [o.uiDir]           work mode's pinned copy (default <home>/ui, built by `workshop pin`)
 * @param {string} [o.loginDir]        folder for the start-at-login launcher (default: the platform's own).
 *                                     Passing it (or WORKSHOP_LOGIN_DIR) turns on startup management into that
 *                                     folder, so a test can exercise it in a temp directory.
 * @returns {Promise<{url: string, port: number, token: string, home: string, dataDir: string, logFile: string, workMode: () => boolean, pinned: PinnedSite, stop: () => Promise<void>}>}
 */
export async function createAgent(o) {
  if (!o || !o.home) throw new Error('createAgent needs a home folder.');
  const home = path.resolve(o.home);
  const root = path.resolve(o.root || REPO);
  const appsDir = path.resolve(o.appsDir || path.join(root, 'apps'));
  const connectorsDir = path.resolve(o.connectorsDir || path.join(root, 'connectors'));
  const env = o.env || process.env;
  const paths = homePaths(home);
  const schemas = SchemaSet.fromDir(path.join(REPO, 'docs', 'schemas'));
  // Where the start-at-login launcher (docs/config.md, features.startAtLogin) lives. It runs this repo's
  // agent with this computer's Node. The launcher sits in the OS login location (the user's home, not the
  // Workshop data home), so loginItem uses its own default home. loginDir (or WORKSHOP_LOGIN_DIR) lets a test
  // write it to a temp folder. manageStartup gates every login side effect: it is off unless the real
  // launcher asks for it or a loginDir is given, so running the tests never writes to the computer's own
  // Startup folder, LaunchAgents or autostart.
  const loginDir = o.loginDir ?? env.WORKSHOP_LOGIN_DIR;
  const manageStartup = o.manageStartup === true || loginDir != null;
  const loginOpts = { repo: REPO, execPath: process.execPath, platform: process.platform, env, dir: loginDir };

  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const leftovers = removeTmpFiles(home);
  const config = await loadConfig(paths.config, schemas);
  const token = await loadToken(paths.token);
  const agentToken = await loadToken(paths.agentToken);
  const log = createLogger({ dir: paths.logs, echo: o.echoLog === true, secrets: [token, agentToken] });
  for (const f of leftovers) log.warn(`Removed a leftover temp file from an interrupted write: ${path.relative(home, f)}`);

  // The data folder (docs/config.md, Data folder). Checked and created before anything else touches it; if it
  // cannot be used the agent stops with a message rather than fall back to another folder.
  const dataDirOverride = o.dataDir !== undefined;
  const dataDirSetting = dataDirOverride ? o.dataDir : (config.dataDir ?? defaultDataDir());
  // App folders are the app ids (shared/app-folders.js); old folders are renamed, and old ids in what they hold
  // rewritten, here, first.
  const checked = prepareDataDir(dataDirSetting, home);
  const { folders } = moveOldFolders(checked.dir, o.oldFolders ?? OLD_FOLDERS, log.for('data'));
  const dataRoot = new DataRoot(checked.dir, folders);
  renameSavedIds(checked.dir, id => dataRoot.folderOf(id), log.for('data'));
  const dataDir = path.resolve(dataRoot.dir);
  for (const rel of removeDataTmpFiles(dataRoot)) log.warn(`Removed a leftover temp file from an interrupted write: ${rel} in the data folder.`);
  const loose = looseDataDir(dataDir);
  for (const rel of cleanScratch(dataDir)) log.info(`Removed working files older than ${SCRATCH_DAYS} days: .scratch/${rel} in the data folder.`);
  if (loose) log.warn(`Other users on this computer can read the data folder (permissions ${loose}). Run: chmod 700 "${dataDir}"`);
  const tracker = new Tracker();
  const dataLock = new KeyedLock(); // shared by collections and files: both live in the data folder
  await moveOldData({ home, root: dataRoot, tracker, log: log.for('data') });

  /** Lines for Settings' health check, and whether all is well. Each line ends with "ok" or says what to do. */
  const healthReport = () => {
    const lines = []; let bad = false;
    const major = Number(process.versions.node.split('.')[0]);
    if (major >= 22) lines.push(`Node ${process.version}: ok.`); else { lines.push(`Node ${process.version}: too old. Workshop needs Node 22 or later.`); bad = true; }
    lines.push(`Workshop ${VERSION}: running on port ${server.address()?.port ?? '?'}: ok.`);
    try { fs.accessSync(dataDir, fs.constants.W_OK); lines.push(`Data folder ${dataDir}: ok.`); }
    catch { lines.push(`Data folder ${dataDir}: not writable. Fix its permissions, or choose another folder above.`); bad = true; }
    const login = startAtLoginStatus(loginOpts);
    lines.push(login.kind === 'unsupported' ? 'Start at login: not available on this system.' : `Start at login: ${login.installed ? 'on' : 'off'}.`);
    for (const c of connectors.list()) {
      const st = c.status || {};
      if (!c.enabled || st.state === 'disabled') { lines.push(`${c.name} connector: off.`); continue; }
      const good = st.state === 'ready';
      if (!good && st.state === 'error') bad = true;
      lines.push(`${c.name} connector ${c.version}: ${good ? 'ok.' : (st.message || st.state)}`);
    }
    return { ok: !bad, lines };
  };

  const configLock = new KeyedLock();
  /** Apply a change to the live config and save it. If saving fails, the change is undone. */
  const commitConfig = mutate => configLock.run('config', async () => {
    const before = structuredClone(config);
    mutate();
    try { await saveConfig(paths.config, config); } catch (e) {
      for (const k of Object.keys(config)) delete config[k];
      Object.assign(config, before);
      log.error(`Could not save config.json: ${e.code || e.message}`);
      fail('internal', 'Workshop could not save its settings. Nothing was changed.');
    }
  });
  // Work mode (docs/run-modes.md, Work mode): the hub and its apps come from the pinned copy on this computer,
  // and no hosted site can pair or use the agent, whatever allowedOrigins says.
  const workMode = () => config.features.workMode === true;
  const pinned = new PinnedSite(path.resolve(o.uiDir || uiDirOf(home)), log.for('work'));
  const appsLock = new KeyedLock();
  const switches = () => appSwitches({ home, repo: root, schemas, workMode: workMode(), uiDir: pinned.uiDir });
  // Work mode with no pinned copy yet (just installed, or work mode just turned on): build it from this
  // install, as `workshop pin` would. Only when there is none at all: a copy whose files changed after it was
  // built is a warning sign, so that still stops with a message until the user runs `workshop pin` again.
  let autoPinTried = false;
  const ensurePinned = () => {
    if (!workMode() || readBuild(pinned.uiDir)) { autoPinTried = false; return; }
    if (autoPinTried) return;
    autoPinTried = true;
    try {
      const { skipped } = pinApps({ home, repo: root, schemas, uiDir: pinned.uiDir });
      log.for('work').info('Work mode: there was no pinned copy, so it was built from this install.');
      for (const x of skipped) log.for('work').warn(`Work mode: ${x.id} is not in the pinned copy: ${x.problem}.`);
    } catch (e) { log.for('work').error(`Work mode: could not build the pinned copy: ${e.message}`); }
  };
  ensurePinned();
  const events = new EventHub({ version: VERSION });
  const store = new Store({ root: dataRoot, schemas, log: log.for('data'), lock: dataLock, tracker });
  const files = new Files({ root: dataRoot, schemas, log: log.for('files'), lock: dataLock, tracker });
  const watch = new FolderWatch({ root: dataRoot, tracker, events, log: log.for('watch') });
  // Approvals and activity (docs/security.md): what agents asked to change, always-allow rules, and the log.
  const activity = new Activity({ dataDir });
  const approvals = new Approvals({
    dataDir, log: log.for('approvals'),
    rules: () => (config.approvals && Array.isArray(config.approvals.rules) ? config.approvals.rules : []),
    saveRules: fn => commitConfig(() => { config.approvals = { ...(config.approvals || {}), rules: fn(config.approvals && Array.isArray(config.approvals.rules) ? config.approvals.rules : []) }; })
  });
  // Tokens saved from Settings (lib/credentials.mjs): secrets by name, and variables' tokens (lib/stored-env.mjs).
  const secretsRead = o.secrets || secretReader();
  const savedEnv = storedEnv(o.env || liveEnv(process.env), { home, read: secretsRead, onValue: v => log.addSecret(v), everyMs: o.env ? 0 : 60000 });
  const connectors = new ConnectorHost({
    dir: connectorsDir, schemas, env: savedEnv.env, home, storageDir: path.join(paths.data, '_connectors'), dataDir, log, events, config: () => config,
    secrets: secretsRead, workMode, approvals, activity
  });
  const creds = credentials({
    home, connectors, secretsRead, savedEnv, log, events, config, commitConfig, platform: o.platform,
    dataDirConnectors: path.join(paths.data, '_connectors'), ownOrigin: () => `http://127.0.0.1:${port}`,
    ...(o.secretWriter ? { save: o.secretWriter.save, remove: o.secretWriter.remove } : {})
  });

  const routines = new Routines({ config: () => config, connectors, dataDir, log: log.for('routines'), events, now: o.now });
  // After Publish: follows published PRs until they merge (claude/after-publish-v1-plan.md).
  const prWatch = new PrWatch({ connectors, log: log.for('pr-watch') });

  let port = 0;
  const ownOrigins = () => [`http://127.0.0.1:${port}`, `http://localhost:${port}`];

  const publicConfig = () => ({
    configVersion: 1,
    port: config.port,
    // The saved value, or the folder in use when nothing is saved (the default, or this run's override).
    dataDir: config.dataDir ?? (dataDirOverride ? dataDir : defaultDataDir()),
    allowedOrigins: [...config.allowedOrigins],
    features: { startAtLogin: config.features.startAtLogin === true, hostedMode: config.features.hostedMode === true, workMode: workMode() },
    connectors: Object.fromEntries(Object.entries(config.connectors || {}).map(([id, c]) => [id, { enabled: c.enabled === true }])),
    home
  });

  function listApps() {
    let dirs = [];
    try { dirs = fs.readdirSync(appsDir, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name); } catch { /* no apps folder */ }
    const apps = [];
    for (const dir of dirs) {
      const file = path.join(appsDir, dir, 'app.json');
      if (!fs.existsSync(file)) continue;
      let manifest;
      try { manifest = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) {
        log.warn(`Skipped apps/${dir}: app.json is not valid JSON.`);
        continue;
      }
      const errs = schemas.validate('app', manifest);
      if (errs.length || manifest.id !== dir) {
        log.warn(`Skipped apps/${dir}: ${errs[0] || `id "${manifest.id}" does not match the folder name`}`);
        continue;
      }
      apps.push({ base: `/apps/${dir}/`, manifest });
    }
    apps.sort((a, b) => (a.manifest.order ?? Infinity) - (b.manifest.order ?? Infinity) || a.manifest.name.localeCompare(b.manifest.name));
    return { apps };
  }

  /** The apps for the data folder's README and readable copy: id, the name people know, and its folder. */
  const folderApps = () => listApps().apps.map(a => ({ id: a.manifest.id, name: a.manifest.name, folder: dataRoot.folderOf(a.manifest.id) }));
  let copying = null;
  /** Make the readable copy (docs/data-format.md, Readable without Workshop); one at a time. */
  const readableCopy = () => (copying ??= makeReadableCopy({ root: dataRoot, store, files, apps: folderApps() })
    .then(r => { log.for('data').info(`Made the readable copy: ${r.collections} collections and ${r.files} files from ${r.apps} apps, in ${r.dir}.`); return r; })
    .finally(() => { copying = null; }));
  try {
    const w = await writeReadme(dataDir, folderApps());
    if (w === 'written') log.for('data').info(`Wrote ${path.join(dataDir, 'README.md')}, which says what each folder is.`);
  } catch (e) { log.warn(`Could not write README.md in the data folder (${e.code || e.message}).`); }
  // Start over (docs/agent-api.md, Reset). One at a time; data writes wait it out (503) so no open window puts
  // deleted data back while it runs. `lastReset` is what Settings shows after the reload the reset event causes.
  const resetTickets = new ResetTickets({ waitMs: o.resetWaitMs }); // resetWaitMs: tests only
  let resetting = false, lastReset = null;
  const WORK_RESET_PHRASE = 'remove every work item'; // connectors/opencode/lib/reset.mjs
  /** The opencode connector's workspace and how many items its .work holds, when it is on and ready. */
  const tandemInfo = () => {
    if (!connectors.has('opencode')) return { available: false, why: 'There is no opencode connector.' };
    const c = connectors.info('opencode');
    const ws = c.status?.details?.workspace;
    if (!c.enabled || c.status?.state !== 'ready' || !ws) return { available: false, why: 'Turn on the opencode connector (Connections) to remove Tandem\'s work items too.' };
    let items = 0;
    try { items = fs.readdirSync(path.join(ws, '.work'), { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.')).length; } catch { /* no .work yet */ }
    return { available: true, workspace: ws, items };
  };
  /** Where the backup zip goes: beside the data folder, else the home folder when that is not writable. */
  const backupDir = () => {
    const beside = path.dirname(dataDir);
    try { fs.accessSync(beside, fs.constants.W_OK); return beside; } catch { return os.homedir(); }
  };
  const resetApps = () => listApps().apps.map(a => {
    const id = a.manifest.id, folder = dataRoot.folderOf(id);
    const size = sizeOf(path.join(dataDir, folder));
    return { id, name: a.manifest.name, folder, bytes: size ? size.bytes : 0, files: size ? size.files : 0 };
  });

  // "Keep a readable copy up to date" (features.readableCopy, off by default): on start and once a day.
  const refreshCopy = () => { if (config.features?.readableCopy === true) readableCopy().catch(e => log.warn(`Could not make the readable copy (${e.code || e.message}).`)); };
  const copyTimer = setInterval(refreshCopy, 24 * 3600 * 1000);
  copyTimer.unref();
  setTimeout(refreshCopy, 5000).unref();

  // ---------- request handling
  async function handle(req, res) {
    const started = Date.now();
    const url = new URL(req.url, 'http://placeholder');
    const p = url.pathname;
    const isApi = p.startsWith('/api/');
    let cors = {};
    res.on('close', () => {
      if (isApi || res.statusCode >= 400) log.for('http').info(`${req.method} ${stripToken(req.url)} ${res.statusCode} ${Date.now() - started}ms`);
    });
    try {
      const host = req.headers.host || '';
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) fail('forbidden', 'This address is not allowed. Use 127.0.0.1.');
      const origin = req.headers.origin;
      const own = origin === undefined || ownOrigins().includes(origin);
      const hosted = !own && !workMode() && config.features.hostedMode === true && config.allowedOrigins.includes(origin);
      if (!own && !hosted) fail('forbidden', workMode() ? 'Work mode is on, so no other site may use Workshop on this computer.' : 'This site is not allowed to use Workshop.');
      if (hosted) cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };

      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...cors, ...API_PREFLIGHT, 'Cache-Control': 'no-store' });
        res.end();
        return;
      }

      const headerOk = same(req.headers['x-workshop-token'], token);
      const cookieOk = same(parseCookies(req).workshop_token, token);

      // An MCP server's sign-in page sends the browser back here (lib/credentials.mjs). Only a sign-in Settings
      // started, by its one-time state, is accepted.
      if (p === '/oauth/callback' && req.method === 'GET') { await creds.callback(res, url); return; }
      if (!isApi) { await handlePage(req, res, url, cookieOk); return; }

      // Tools for agents (docs/agent-api.md): programs on this computer, never pages, with the agent token only.
      if (p === '/api/tools' || p.startsWith('/api/tools/')) { await handleTools(req, res, url); return; }
      if (p === '/api/mcp') { await handleMcpRequest(req, res); return; }

      if (p === '/api/health') {
        if (req.method !== 'GET') fail('method_not_allowed', 'Use GET.');
        sendJson(res, 200, { app: 'workshop-agent', api: 1, version: VERSION, site: SITE.workshop }, cors);
        return;
      }
      if (p === '/api/session') {
        if (req.method !== 'GET') fail('method_not_allowed', 'Use GET.');
        if (!own) fail('forbidden', 'Pair this site with Connect instead.');
        if (!cookieOk) fail('unauthorized', 'This browser is not signed in. Run workshop open.');
        sendJson(res, 200, { api: 1, token, agentOrigin: ownOrigins()[0] }, cors);
        return;
      }
      const queryOk = p === '/api/events' && same(url.searchParams.get('token'), token);
      const authed = headerOk || (cookieOk && own && req.method === 'GET') || queryOk;
      if (!authed) fail('unauthorized', 'Not connected to Workshop on this computer. Click Connect to pair this site again.');
      if ((req.method === 'PUT' || req.method === 'POST' || req.method === 'DELETE') && !headerOk) fail('unauthorized', 'Writes need the X-Workshop-Token header.');
      await handleApi(req, res, url, { own, cors });
    } catch (e) {
      if (!(e instanceof HttpError)) log.error(`Unexpected error on ${req.method} ${stripToken(req.url)}: ${e && (e.stack || e.message)}`);
      if (res.headersSent) { res.end(); return; }
      await drain(req);
      const err = e instanceof HttpError ? e : new HttpError('internal', 'Something went wrong in the agent. See the log for details.');
      if (isApi) sendJson(res, err.status, { error: err.message, code: err.code, ...(err.extra || {}) }, cors);
      else sendText(res, err.status, err.message);
    }
  }

  async function handlePage(req, res, url, cookieOk) {
    if (req.method !== 'GET' && req.method !== 'HEAD') fail('method_not_allowed', 'Use GET.');
    const q = url.searchParams.get('token');
    if (q !== null && url.pathname !== '/pair') {
      url.searchParams.delete('token');
      const qs = url.searchParams.toString();
      const headers = { Location: url.pathname + (qs ? `?${qs}` : ''), 'Cache-Control': 'no-store' };
      if (same(q, token)) headers['Set-Cookie'] = `workshop_token=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`;
      res.writeHead(303, headers);
      res.end();
      return;
    }
    if (url.pathname === '/pair') { pairPage(res, url, cookieOk); return; }
    // Browsers ask for /favicon.ico on pages with no icon link (the pair page, a JSON answer): send the icon.
    if (url.pathname === '/favicon.ico') { serveStatic(req, res, '/icons/favicon-32.png', { root, appsDir }); return; }
    if (workMode()) {
      // Work mode: everything comes from the pinned copy, checked file by file. Without a usable copy, "/"
      // says why and the Settings page is served as usual, so work mode can be turned off again.
      ensurePinned();
      const s = pinned.current();
      if (s.ok) { pinned.serve(req, res, url.pathname === '/index.html' ? '/' : url.pathname); return; }
      if (url.pathname === '/' || url.pathname === '/index.html') {
        sendHtml(res, 503, page('Workshop', `<p>Work mode is on, but Workshop cannot open: ${escapeHtml(s.problem)}</p><p><a href="${LOCAL_PAGE}">Open Settings</a> to turn work mode off.</p>`));
        return;
      }
      serveStatic(req, res, url.pathname, { root, appsDir });
      return;
    }
    // The hub lives on the hosted site; the agent's own page is Workshop on this computer (Settings).
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(302, { Location: LOCAL_PAGE + url.search, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    serveStatic(req, res, url.pathname, { root, appsDir });
  }

  const page = (title, body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>${body}`;

  function pairPage(res, url, cookieOk) {
    const origin = url.searchParams.get('origin') || '';
    if (!cookieOk) {
      // The cookie is SameSite=Strict, so a pairing window opened from the hosted site (a cross-site
      // navigation) arrives without it. Reload once from this page, a same-site navigation that carries it.
      if (url.searchParams.get('again') !== '1') {
        const again = new URL(url); again.searchParams.set('again', '1');
        const target = JSON.stringify(again.pathname + again.search).replace(/</g, '\\u003c');
        sendHtml(res, 200, page('Workshop', `<p>Checking that this browser is signed in.</p><script>location.replace(${target});</script>`));
        return;
      }
      sendHtml(res, 401, page('Workshop', '<p>This browser is not signed in to Workshop on this computer. Run <code>workshop open</code>, then click Connect again.</p>'));
      return;
    }
    if (!origin || schemas.validate({ $ref: 'common.schema.json#/$defs/origin' }, origin).length) {
      sendHtml(res, 403, page('Workshop', '<p>That pairing link is not valid. Click Connect on the site again.</p>'));
      return;
    }
    if (workMode()) { sendHtml(res, 403, page('Workshop', '<p>Work mode is on, so no site can pair with Workshop on this computer.</p>')); return; }
    if (config.features.hostedMode !== true) { sendHtml(res, 403, page('Workshop', '<p>Hosted mode is off. Turn it on in <a href="/" target="_blank">Workshop on this computer</a>, then click Connect again.</p>')); return; }
    if (!config.allowedOrigins.includes(origin)) {
      sendHtml(res, 403, page('Workshop', `<p>${escapeHtml(origin)} is not an allowed site. Add it in <a href="/" target="_blank">Workshop on this computer</a>, then click Connect again.</p>`));
      return;
    }
    const js = v => JSON.stringify(v).replace(/</g, '\\u003c');
    const payload = js({ type: 'workshop-pair', api: 1, url: ownOrigins()[0], token });
    sendHtml(res, 200, page('Pair Workshop', `
<p>Allow <strong>${escapeHtml(origin)}</strong> to use Workshop on this computer?</p>
<button id="allow" type="button">Allow</button>
<script>
document.getElementById('allow').addEventListener('click', function () {
  if (window.opener) window.opener.postMessage(${payload}, ${js(origin)});
  window.close();
});
</script>`));
  }

  /**
   * /api/tools: read actions connectors mark `agent: true`, for Tandem's scripts. The agent token (<home>/agent-token)
   * is the only key: the per-install token and the sign-in cookie are not accepted, a request from a page (any Origin
   * header) is refused, and nothing here can write, confirm, or change settings. GET lists the tools; POST
   * /api/tools/<connector>/<action> runs one.
   */
  async function handleTools(req, res, url) {
    if (req.headers.origin !== undefined) fail('forbidden', 'Tools are for programs on this computer, not web pages.');
    if (!same(req.headers['x-workshop-agent-token'], agentToken)) fail('unauthorized', 'Send the agent token (the agent-token file in the Workshop home) as X-Workshop-Agent-Token.');
    const parts = url.pathname.split('/').filter(Boolean).slice(2); // after "api/tools"
    if (parts.length === 0) {
      if (req.method !== 'GET') fail('method_not_allowed', 'Use GET.');
      sendJson(res, 200, { tools: connectors.agentTools() }, {});
      return;
    }
    // An agent checks on a request it made: status, and the result once approved. Never the arguments.
    if (parts[0] === 'approvals' && parts.length === 2) {
      if (req.method !== 'GET') fail('method_not_allowed', 'Use GET.');
      const r = approvals.get(parts[1]);
      if (!r) fail('not_found', `There is no approval ${parts[1]}.`);
      sendJson(res, 200, { id: r.id, status: r.status, title: r.title, ...(r.result !== undefined ? { result: r.result } : {}), ...(r.error ? { error: r.error } : {}), ...(r.note ? { note: r.note } : {}) }, {});
      return;
    }
    if (parts.length !== 2) fail('not_found', 'Not found.');
    if (req.method !== 'POST') fail('method_not_allowed', 'Use POST.');
    const [id, action] = parts;
    if (!NAME.test(id)) fail('bad_request', `"${id}" is not a valid connector name.`);
    if (!ACTION.test(action)) fail('bad_request', `"${action}" is not a valid action name.`);
    const body = (await readJsonBody(req, MB)) ?? {};
    const result = await connectors.callForAgent(id, action, body);
    log.for('tools').info(`An agent ran ${id} ${action}.`);
    sendJson(res, 200, { result }, {});
  }

  // The manager tools' data access: the same store and files, telling open windows about each write as a PUT does.
  const managerDeps = {
    home, activity,
    store: {
      get: (app, c) => store.get(app, c),
      put: async (app, c, body) => { const saved = await store.put(app, c, body); events.send('data', { app, collection: c, rev: saved.rev, updatedAt: saved.updatedAt, client: null }); return saved; }
    },
    files: {
      list: (app, f) => files.list(app, f),
      read: (app, f) => files.read(app, f),
      put: async (app, f, body) => { const saved = await files.put(app, f, body); events.send('file', { app, path: f, mtime: saved.mtime, client: null }); return saved; }
    }
  };

  /**
   * /api/mcp: Workshop as an MCP server for opencode (docs/agent-api.md, MCP for agents), with the manager tools. The same key and rules as
   * /api/tools: the agent token (as X-Workshop-Agent-Token, or Authorization: Bearer), never from a web page.
   */
  async function handleMcpRequest(req, res) {
    if (req.headers.origin !== undefined) fail('forbidden', 'MCP is for programs on this computer, not web pages.');
    const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
    if (!same(req.headers['x-workshop-agent-token'], agentToken) && !(bearer && same(bearer[1], agentToken))) fail('unauthorized', 'Send the agent token (the agent-token file in the Workshop home) as X-Workshop-Agent-Token.');
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST', 'Content-Type': 'application/json' }); res.end(JSON.stringify({ code: 'method_not_allowed', error: 'Use POST. Workshop answers in JSON; it has no event stream.' })); return; }
    let body;
    try { body = await readJsonBody(req, MB); } catch { sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not valid JSON.' } }, {}); return; }
    const r = await handleMcp(body, { connectors, approvals, version: VERSION, manager: managerDeps });
    if (r.body === null) { res.writeHead(202); res.end(); return; }
    sendJson(res, r.status, r.body, {});
  }

  async function handleApi(req, res, url, { own, cors }) {
    const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"
    const m = req.method;
    const only = (...methods) => { if (!methods.includes(m)) fail('method_not_allowed', `Use ${methods.join(' or ')}.`); };
    const name = (v, what) => { if (!NAME.test(v)) fail('bad_request', `"${v}" is not a valid ${what} name.`); return v; };
    const ok = body => sendJson(res, 200, body, cors);

    if (parts[0] === 'apps' && parts.length === 1) { only('GET'); ok(listApps()); return; }

    // Tokens & sign-ins (lib/credentials.mjs): save, remove and list secrets, and MCP sign-in, from Settings.
    if (parts[0] === 'secrets' || parts[0] === 'signin' || parts[0] === 'signout') { if (await creds.api(req, parts, { own, ok })) return; }

    // What is stored where (docs/agent-api.md, Storage): sizes and paths, never contents. The data folder's path is
    // already in GET /api/config, so hosted pages may read this too.
    if (parts[0] === 'storage' && parts.length === 1) {
      only('GET');
      const r = storageReport({ home, dataDir });
      const copy = fs.statSync(path.join(dataDir, 'Readable copy'), { throwIfNoEntry: false });
      ok({ ...r, readableCopy: copy ? { path: path.join(dataDir, 'Readable copy'), modified: new Date(copy.mtimeMs).toISOString() } : null });
      return;
    }
    // Delete one thing the storage report lists as no longer used (an old copy, the trash, the backups), after the
    // person confirmed it in Settings. Local only, and a write. Only paths the report names can be deleted.
    if (parts[0] === 'storage' && parts[1] === 'delete' && parts.length === 2) {
      only('POST');
      if (!own) fail('local_only', 'Delete files from Workshop on this computer.');
      const body = await readJsonBody(req);
      const r = storageReport({ home, dataDir });
      const id = body && body.id;
      const targets = {
        trash: path.join(dataDir, '.trash'),
        backups: path.join(dataDir, '.backups'),
        ...Object.fromEntries(r.leftovers.map(l => [l.id, l.path])),
      };
      if (typeof id !== 'string' || !Object.hasOwn(targets, id)) fail('bad_request', 'That is not something Workshop can delete.');
      const target = targets[id];
      const size = r.leftovers.find(l => l.id === id)?.size || (id === 'trash' ? r.trash : r.backups);
      try { await fs.promises.rm(target, { recursive: true, force: true }); } catch (e) { fail('internal', `Workshop could not delete ${target} (${e.code || e.message}).`); }
      log.for('data').info(`Deleted ${target} from Settings (${size ? `${size.files} files, ${size.bytes} bytes` : 'empty'}).`);
      ok({ deleted: target });
      return;
    }
    // Start over (docs/agent-api.md, Reset). Local only. GET is the plan and a ticket; POST runs it with the ticket
    // (at least 10 seconds old) and the typed phrase. Saves a zip of everything that goes, reads it back, then deletes.
    if (parts[0] === 'reset' && parts.length === 1) {
      only('GET', 'POST');
      if (!own) fail('local_only', 'Start over from Workshop on this computer, or run workshop reset.');
      if (m === 'GET') {
        // The phrases, so pages ask for exactly what this agent checks ({n} is the number of apps).
        const phrases = { everything: expectedPhrase({ everything: true }), one: expectedPhrase({ count: 1 }), many: expectedPhrase({ count: 2 }).replace('2', '{n}'), workOnly: expectedPhrase({ count: 0, tandem: true }) };
        ok({ apps: resetApps(), tandem: tandemInfo(), dataDir, backupDir: backupDir(), running: resetting, last: lastReset, phrases, ...resetTickets.issue() });
        return;
      }
      ok(await runReset(await readJsonBody(req)));
      return;
    }
    if (parts[0] === 'storage' && parts[1] === 'readable' && parts.length === 2) {
      only('POST');
      try { ok(await readableCopy()); } catch (e) { fail('internal', `Workshop could not make the readable copy (${e.code || e.message}).`); }
      return;
    }

    // The health check for Settings: the parts of `workshop doctor` the running agent can see for itself (it runs no
    // programs, docs/security.md). Local only: it names folders on this computer.
    if (parts[0] === 'doctor' && parts.length === 1) {
      only('GET');
      if (!own) fail('local_only', 'The health check runs in Workshop on this computer.');
      ok(healthReport());
      return;
    }

    // Settings' Update button (lib/terminal.mjs): opens a terminal you can see running "workshop update --restart".
    // The agent runs no git itself; the update runs in that window. Local only, and a write (needs the token header).
    if (parts[0] === 'update-terminal' && parts.length === 1) {
      only('POST');
      if (!own) fail('local_only', 'Update from Workshop on this computer.');
      try { await (o.openUpdateTerminal || openUpdateTerminal)({ execPath: process.execPath, repo: REPO }); }
      catch (e) {
        if (e && e.status === 501) fail('unavailable', e.message);
        fail('internal', (e && e.message) || 'Could not open a terminal. Copy the command instead.');
      }
      log.for('update').info('Opened a terminal running workshop update.');
      ok({ ok: true, command: updateArgv({ execPath: process.execPath, repo: REPO }).slice(1).join(' ') });
      return;
    }

    // Turning apps on and off (docs/apps.md). Saved in <home>/apps.json; in work mode the pinned copy is rebuilt
    // from what is already on this computer. Downloading an app is `workshop apps on <app>`: the agent runs no git.
    if (parts[0] === 'app-switches') {
      if (parts.length === 1) { only('GET'); ok(switches()); return; }
      if (parts.length !== 2) fail('not_found', 'Not found.');
      only('PUT');
      if (!own) fail('local_only', 'Turn apps on and off from Workshop on this computer.');
      const id = name(parts[1], 'app');
      const body = await readJsonBody(req, 64 * 1024);
      if (!body || typeof body !== 'object' || typeof body.on !== 'boolean' || Object.keys(body).length !== 1) fail('bad_request', 'Send {"on": true} or {"on": false}.');
      const app = switches().apps.find(a => a.id === id);
      if (!app) fail('not_found', `There is no ${id} app.`);
      if (!app.canTurnOff) fail('bad_request', `${app.name} is always on.`);
      const areaOf = app.area && switches().areas.find(a => a.id === app.area);
      if (body.on && areaOf) fail('bad_request', `${app.name} is off with ${areaOf.label}. Turn ${areaOf.label} on first.`);
      await appsLock.run('apps', async () => {
        const off = readOff(home);
        if (body.on) off.delete(id); else off.add(id);
        await writeOff(home, off);
        log.for('apps').info(`${app.name} turned ${body.on ? 'on' : 'off'}.`);
        if (!workMode()) return;
        try {
          const { skipped } = pinApps({ home, repo: root, schemas, uiDir: pinned.uiDir });
          for (const x of skipped) log.for('work').warn(`${x.id} is not in the pinned copy: ${x.problem}.`);
        } catch (e) {
          log.for('work').error(`Could not rebuild the pinned copy: ${e.message}`);
          fail('internal', `${app.name} is ${body.on ? 'on' : 'off'}, but the pinned copy could not be rebuilt: ${e.message} Run "workshop pin" to see why.`);
        }
      });
      const view = switches();
      const now = view.apps.find(a => a.id === id);
      ok({ ...view, changed: id, download: view.workMode && now.on && now.separate && !now.downloaded ? now.command : null });
      return;
    }

    // Areas (docs/apps.md, Areas): turn a whole kind of work on or off. Saved next to the app switches in
    // <home>/apps.json; the apps' own switches are kept. In work mode the pinned copy is rebuilt.
    if (parts[0] === 'app-areas') {
      if (parts.length !== 2) fail('not_found', 'Not found.');
      only('PUT');
      if (!own) fail('local_only', 'Turn areas on and off from Workshop on this computer.');
      const id = name(parts[1], 'area');
      const body = await readJsonBody(req, 64 * 1024);
      if (!body || typeof body !== 'object' || typeof body.on !== 'boolean' || Object.keys(body).length !== 1) fail('bad_request', 'Send {"on": true} or {"on": false}.');
      const area = switches().areas.find(a => a.id === id);
      if (!area) fail('not_found', `There is no ${id} area.`);
      await appsLock.run('apps', async () => {
        const off = readAreasOff(home);
        if (body.on) off.delete(id); else off.add(id);
        await writeAreasOff(home, off);
        log.for('apps').info(`${area.label} turned ${body.on ? 'on' : 'off'}.`);
        if (!workMode()) return;
        try {
          const { skipped } = pinApps({ home, repo: root, schemas, uiDir: pinned.uiDir });
          for (const x of skipped) log.for('work').warn(`${x.id} is not in the pinned copy: ${x.problem}.`);
        } catch (e) {
          log.for('work').error(`Could not rebuild the pinned copy: ${e.message}`);
          fail('internal', `${area.label} is ${body.on ? 'on' : 'off'}, but the pinned copy could not be rebuilt: ${e.message} Run "workshop pin" to see why.`);
        }
      });
      ok({ ...switches(), changed: id, download: null });
      return;
    }

    // Data and files paths are checked as the client sent them, segment by segment, before any normalization
    // (docs/agent-api.md, Endpoints). The URL parser would turn "notes/../pages" into "pages"; this never does.
    const raw = rawApiSegments(req.url);
    if (raw[0] === 'data' || raw[0] === 'files') {
      if (raw.length < 2) fail('not_found', 'Not found.');
      await (raw[0] === 'data' ? handleData : handleFiles)(req, res, url, raw.slice(1).map(decodeSegment), ok, only);
      return;
    }
    if (parts[0] === 'data' || parts[0] === 'files') fail('bad_request', 'That path is not valid.');

    if (parts[0] === 'connectors') {
      if (parts.length === 1) { only('GET'); ok({ connectors: connectors.list() }); return; }
      const id = name(parts[1], 'connector');
      if (!connectors.has(id)) fail('not_found', `There is no ${id} connector.`);
      if (parts.length === 2) { only('GET'); ok(connectors.info(id)); return; }
      if (parts.length === 3 && parts[2] === 'config') {
        if (m === 'GET') { ok(connectors.configView(id)); return; }
        only('GET', 'PUT');
        connectors.configView(id); // 503 if the module did not load
        const body = await readJsonBody(req, MB);
        const errs = schemas.validate('connector-config-put', body);
        if (errs.length) fail('bad_request', `Send {"config": {...}}: ${errs[0]}`);
        // A token pasted where its name goes is moved into the secret store, and the name saved instead.
        if (own) body.config = (await creds.moveOut(id, connectors.configView(id).schema, body.config)).value;
        connectors.checkConfig(id, body.config);
        // A hosted page may change only fields the connector marks x-workshop-hosted.
        if (!own) {
          const locked = connectors.hostedLocked(id, body.config);
          if (locked.length) fail('local_only', `Change ${locked.join(', ')} from Workshop on this computer.`);
        }
        await commitConfig(() => {
          config.connectors[id] = { ...(config.connectors[id] || { enabled: false }), config: structuredClone(body.config) };
        });
        await connectors.configChanged(id);
        events.send('config', { changed: [`connector:${id}`] });
        ok(connectors.configView(id));
        return;
      }
      if (parts.length === 3) {
        only('POST');
        const action = parts[2];
        if (!ACTION.test(action)) fail('bad_request', `"${action}" is not a valid action name.`);
        const body = (await readJsonBody(req, MB)) ?? {};
        ok({ result: await connectors.call(id, action, body) });
        return;
      }
      fail('not_found', 'Not found.');
    }

    // Approvals (docs/agent-api.md, Approvals): what agents asked to change, waiting for you; your decisions; and
    // always-allow rules. Rules are a security setting: added or removed only from Workshop on this computer.
    if (parts[0] === 'approvals') {
      if (parts.length === 1) {
        only('GET');
        const status = url.searchParams.get('status');
        if (status && !['waiting', 'approved', 'failed', 'rejected'].includes(status)) fail('bad_request', 'status is waiting, approved, failed or rejected.');
        const list = approvals.list({ status: status || undefined, limit: 50 });
        ok({ approvals: await Promise.all(list.map(r => connectors.viewApproval(r))), waiting: approvals.waiting() });
        return;
      }
      if (parts[1] === 'rules') {
        if (parts.length === 2) { only('GET'); ok({ rules: approvals.rules() || [] }); return; }
        if (parts.length === 3) {
          only('DELETE');
          if (!own) fail('local_only', 'Remove always-allow rules from Workshop on this computer.');
          if (!(await approvals.removeRule(parts[2]))) fail('not_found', 'There is no such rule.');
          ok({ rules: approvals.rules() || [] });
          return;
        }
      }
      if (parts.length === 2) {
        const r = approvals.get(parts[1]);
        if (!r) fail('not_found', `There is no approval ${parts[1]}.`);
        if (m === 'GET') { ok(await connectors.viewApproval(r)); return; }
        only('POST');
        const body = (await readJsonBody(req, MB)) ?? {};
        if (typeof body.approve !== 'boolean') fail('bad_request', 'Send {"approve": true, "digest": "..."} or {"approve": false}.');
        if (body.always === true && !own) fail('local_only', 'Add always-allow rules from Workshop on this computer.');
        ok(await connectors.decideApproval(parts[1], { approve: body.approve, digest: body.digest, always: body.always === true, note: typeof body.note === 'string' ? body.note : '' }));
        return;
      }
      fail('not_found', 'Not found.');
    }

    // Activity (docs/agent-api.md, Activity): the activity log, newest first, and when each connector was last used.
    if (parts[0] === 'activity' && parts.length === 1) {
      only('GET');
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 100));
      const conn = url.searchParams.get('connector') || undefined;
      const by = url.searchParams.get('by') || undefined;
      ok({ entries: activity.recent({ limit, connector: conn, by }), lastUsed: activity.lastUsed() });
      return;
    }

    // Connected AI (docs/agent-api.md, Connected AI): which AI apps use Workshop's manager tools, what each may
    // read (the switches `workshop mcp access` changes) and what they did lately. Changes only from this computer.
    if (parts[0] === 'ai') {
      const aiOpts = o.aiApps || {};
      const view = () => ({
        areas: readAccess(home), defaults: { ...AREAS },
        apps: aiAppsStatus({ env: aiOpts.env || process.env, desktopFile: aiOpts.desktopFile, skillsDir: aiOpts.skillsDir }),
        recent: activity.recent({ limit: Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50)), by: 'ai' })
      });
      if (parts.length === 1) { only('GET'); ok(view()); return; }
      if (parts[1] === 'access' && parts.length === 3) {
        only('PUT');
        if (!own) fail('local_only', 'Change what AI apps may use from Workshop on this computer.');
        if (!Object.hasOwn(AREAS, parts[2])) fail('not_found', `There is no ${parts[2]} area.`);
        const body = await readJsonBody(req, 4096);
        if (!body || typeof body !== 'object' || typeof body.on !== 'boolean' || Object.keys(body).length !== 1) fail('bad_request', 'Send {"on": true} or {"on": false}.');
        await writeAccess(home, parts[2], body.on);
        log.for('ai').info(`${parts[2]} turned ${body.on ? 'on' : 'off'} for AI apps.`);
        events.send('config', { changed: ['ai'] });
        ok(view());
        return;
      }
      if (parts[1] === 'connect' && parts.length === 3) {
        only('POST');
        if (!own) fail('local_only', 'Connect AI apps from Workshop on this computer.');
        const st = aiAppsStatus({ env: aiOpts.env || process.env, desktopFile: aiOpts.desktopFile, skillsDir: aiOpts.skillsDir });
        let message;
        if (parts[2] === 'claude-desktop') {
          try { await addToClaudeDesktop(st.claudeDesktop.file, serveCommand(aiOpts.env || process.env)); } catch (e) { fail('bad_request', e.message); }
          message = 'Added Workshop to Claude desktop. Quit and reopen Claude desktop to load it.';
        } else if (parts[2] === 'opencode') {
          const done = copySkillsTo(st.opencode.dir);
          message = `Copied ${done.length} skill${done.length === 1 ? '' : 's'} to opencode. Its tools already come from Workshop.`;
        } else fail('not_found', `Workshop cannot connect ${parts[2]} from here.`);
        log.for('ai').info(message);
        events.send('config', { changed: ['ai'] });
        ok({ ...view(), message });
        return;
      }
      fail('not_found', 'Not found.');
    }

    // Ship check (docs/agent-api.md, Ship check): each product's Acceptance flows and what Tandem last proved about
    // them; PUT saves one product's flows into its note (a Notes write, like PUT /api/files).
    if (parts[0] === 'ship') {
      const shipDeps = () => {
        let ws = null;
        try { const c = connectors.has('opencode') ? connectors.info('opencode') : null; ws = (c && c.enabled && c.status?.details?.workspace) || null; } catch { ws = null; }
        return { ...managerDeps, workspace: ws || undefined };
      };
      if (parts.length === 1) { only('GET'); ok(await shipCheck(shipDeps(), { product: url.searchParams.get('product') || undefined })); return; }
      // Release checks (Builds 8.3.0): POST starts one, PUT changes one; seen hides a Needs your eyes item.
      const plain = async (fn) => {
        try { ok(await fn()); } catch (e) {
          if (e && e.code === 'not_found') fail('not_found', e.message);
          if (e && e.code) throw e;
          fail('bad_request', e.message);
        }
      };
      if (parts[1] === 'runs' && parts.length === 2) {
        only('POST');
        const body = await readJsonBody(req, MB);
        if (!body || typeof body !== 'object') fail('bad_request', 'Send {"product": "<slug>", "ref": "release/12-10", "label": "12/10 release"}.');
        await plain(() => startRelease(managerDeps, body));
        return;
      }
      if (parts[1] === 'runs' && parts.length === 3) {
        only('PUT');
        const body = await readJsonBody(req, MB);
        if (!body || typeof body !== 'object') fail('bad_request', 'Send {"flows": [...]}, {"tests": "cover"|"skip"}, {"validate": true}, {"decision": {...}} or {"cancel": true}.');
        await plain(() => updateRelease(managerDeps, parts[2], body));
        return;
      }
      if (parts[1] === 'seen' && parts.length === 2) {
        only('PUT');
        const body = await readJsonBody(req, MB);
        await plain(() => markSeen(managerDeps, body && body.key));
        return;
      }
      if (parts[1] === 'flows' && parts.length === 3) {
        only('PUT');
        const body = await readJsonBody(req, MB);
        if (!body || typeof body !== 'object' || !Array.isArray(body.flows)) fail('bad_request', 'Send {"flows": [{"id": "FLOW-1", "name": "...", "steps": "Given ..., when ..., then ...", "pages": ["/orders"]}]}.');
        try { ok(await saveFlows(managerDeps, parts[2], body.flows)); } catch (e) {
          if (e && e.code === 'not_found') fail('not_found', e.message);
          if (e && e.code) throw e;
          fail('bad_request', e.message);
        }
        return;
      }
      fail('not_found', 'Not found.');
    }

    // Routines (docs/agent-api.md, Routines): what runs on a schedule on this computer, and recent runs.
    if (parts[0] === 'routines') {
      if (parts.length === 1) {
        if (m === 'GET') { ok(routines.view()); return; }
        only('PUT');
        if (!own) fail('local_only', 'Change routines from Workshop on this computer.');
        const body = (await readJsonBody(req, MB)) ?? {};
        const list = routines.check(body.routines);
        await commitConfig(() => { config.routines = list; });
        events.send('config', { changed: ['routines'] });
        ok(routines.view());
        return;
      }
      if (parts.length === 3 && parts[2] === 'run') {
        only('POST');
        if (!own) fail('local_only', 'Run routines from Workshop on this computer.');
        ok(await routines.runNow(parts[1]));
        return;
      }
      fail('not_found', 'Not found.');
    }

    if (parts[0] === 'config' && parts.length === 1) {
      if (m === 'GET') { ok(publicConfig()); return; }
      only('GET', 'PUT');
      if (!own) fail('local_only', 'Change settings from Workshop on this computer.');
      const body = await readJsonBody(req, MB);
      const errs = schemas.validate('config-patch', body);
      if (errs.length) fail('invalid_config', `That setting is not valid: ${errs[0]}`);
      const changed = [];
      const toggled = [];
      if (body.dataDir !== undefined) {
        const problem = dataDirProblem(body.dataDir, home);
        if (problem) fail('invalid_config', problem);
      }
      const restartRequired = (body.port !== undefined && body.port !== port)
        || (body.dataDir !== undefined && path.relative(path.resolve(body.dataDir), dataDir) !== '');
      const loginBefore = config.features.startAtLogin === true;
      const loginAsked = body.features && Object.prototype.hasOwnProperty.call(body.features, 'startAtLogin');
      await commitConfig(() => {
        if (body.port !== undefined) { config.port = body.port; changed.push('port'); }
        if (body.dataDir !== undefined) { config.dataDir = body.dataDir; changed.push('dataDir'); }
        if (body.allowedOrigins) { config.allowedOrigins = [...body.allowedOrigins]; changed.push('allowedOrigins'); }
        if (body.features) { config.features = { ...config.features, ...body.features }; changed.push('features'); }
        if (body.connectors) {
          changed.push('connectors');
          for (const [id, c] of Object.entries(body.connectors)) {
            const before = config.connectors[id]?.enabled === true;
            config.connectors[id] = { ...(config.connectors[id] || {}), enabled: c.enabled };
            if (before !== c.enabled) toggled.push([id, c.enabled]);
          }
        }
      });
      for (const [id, on] of toggled) await connectors.enabledChanged(id, on);
      // Make start at login match the saved flag. The flag is already saved, so this is best effort: a
      // startup folder that cannot be written logs a warning and never fails the settings change.
      if (manageStartup && loginAsked && config.features.startAtLogin === true !== loginBefore) {
        const want = config.features.startAtLogin === true;
        const r = await applyStartAtLogin(want, loginOpts);
        if (!r.ok) log.warn(`Could not ${want ? 'turn on' : 'turn off'} start at login: ${r.error}`);
      }
      if (changed.length) events.send('config', { changed });
      ok({ config: publicConfig(), restartRequired });
      return;
    }

    if (parts[0] === 'events' && parts.length === 1) { only('GET'); events.open(req, res, cors); return; }

    fail('not_found', 'Not found.');
  }

  /** POST /api/reset. Body: {apps: [id] | 'all', tandem: boolean, phrase, ticket}. */
  async function runReset(body) {
    if (resetting) fail('conflict', 'Workshop is already starting over.');
    const b = body && typeof body === 'object' ? body : {};
    const all = resetApps();
    const ids = b.apps === 'all' ? all.map(a => a.id) : b.apps;
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) fail('bad_request', 'Send apps as a list of app ids, or "all".');
    const unknown = ids.filter(id => !all.some(a => a.id === id));
    if (unknown.length) fail('bad_request', `There is no ${unknown[0]} app.`);
    const apps = all.filter(a => ids.includes(a.id));
    const everything = apps.length === all.length && all.length > 0;
    const tandem = b.tandem === true;
    const want = expectedPhrase({ everything, count: apps.length, tandem });
    if (!want) fail('bad_request', 'Pick at least one app, or Tandem\'s work items.');
    if (typeof b.phrase !== 'string' || b.phrase.trim() !== want) fail('bad_request', `Type "${want}" to confirm.`);
    const t = tandem ? tandemInfo() : null;
    if (t && !t.available) fail('unavailable', t.why);
    const why = resetTickets.take(b.ticket);
    if (why) fail('bad_request', why);

    resetting = true;
    const at = new Date();
    const dlog = log.for('reset');
    events.send('reset', { state: 'started' });
    let done = false;
    try {
      const targets = resetTargets({ dataDir, apps, everything });
      const work = t ? [{ abs: path.join(t.workspace, '.work'), zip: 'Tandem work items/.work' }] : [];
      const list = listFiles([...targets, ...work]);
      const readme = readmeText({ dataDir, workspace: t && t.workspace, apps, everything, when: at });
      let zip, zipPath = null;
      try {
        zipPath = backupPath(backupDir(), at);
        zip = writeZip(zipPath, [{ name: 'README.txt', data: Buffer.from(readme, 'utf8'), mtime: at }, ...list]);
        const back = readZip(zipPath);
        if (back.length !== list.length + 1) throw new Error('The backup zip is missing files.');
      } catch (e) {
        if (zip && zipPath) { try { fs.rmSync(zipPath, { force: true }); } catch { /* leave it */ } } // a zip that does not read back is no backup
        fail('internal', `Nothing was deleted: the backup could not be saved (${e.code || e.message}).`);
      }
      dlog.info(`Saved a backup before starting over: ${zipPath} (${list.length} files, ${zip.bytes} bytes).`);
      let tandemResult = null;
      if (t) {
        try { tandemResult = await connectors.call('opencode', 'work.reset', { args: { confirm: WORK_RESET_PHRASE }, confirm: true }); }
        catch (e) { fail(e instanceof HttpError ? e.code : 'internal', `The backup is saved (${zipPath}) and no app data was deleted, but Tandem's work items could not be removed: ${e.message}`); }
      }
      const failed = deleteTargets(targets);
      try { await writeReadme(dataDir, folderApps()); } catch { /* written on the next start */ }
      lastReset = {
        at: at.toISOString(), everything, apps: apps.map(a => ({ id: a.id, name: a.name, folder: a.folder })),
        backup: { path: zipPath, bytes: zip.bytes, files: list.length },
        tandem: tandemResult ? { workspace: t.workspace, removed: tandemResult.removed.length, kept: tandemResult.kept, failed: tandemResult.failed, stopped: tandemResult.stopped } : null,
        failed
      };
      dlog.info(`Started over: ${everything ? 'every app' : apps.map(a => a.name).join(', ') || 'no apps'}${tandemResult ? `, ${tandemResult.removed.length} work items` : ''}. ${failed.length ? `Could not delete ${failed.length}: ${failed.join('; ')}` : 'All deleted.'}`);
      done = true;
      return lastReset;
    } catch (e) {
      lastReset = { at: at.toISOString(), error: e.message };
      dlog.warn(`Start over stopped: ${e.message}`);
      throw e;
    } finally {
      resetting = false;
      events.send('reset', { state: done ? 'done' : 'failed' });
    }
  }

  /** The value, or null when it is a not_found error (a collection or file that was never written). */
  const orNull = p => p.catch(e => { if (e instanceof HttpError && e.code === 'not_found') return null; throw e; });

  const clientOf = req => { const c = req.headers['x-workshop-client']; return typeof c === 'string' && CLIENT.test(c) ? c : null; };

  /** /api/data/<app>[/<collection>]. `segs` are decoded segments after "data". */
  async function handleData(req, res, url, segs, ok, only) {
    const app = appId(segs[0]);
    if (segs.length === 1) { only('GET'); ok({ app, collections: await store.list(app) }); return; }
    const collection = collectionName(segs.slice(1));
    // Not written yet is an answer, not an error (docs/agent-api.md): 200 with null, so a browser console
    // does not show a failed request for every feature someone has not used.
    if (req.method === 'GET') { ok(await orNull(store.get(app, collection))); return; }
    only('GET', 'PUT');
    if (resetting) fail('unavailable', 'Workshop is starting over. This window reloads in a moment.');
    const body = await readJsonBody(req, 10 * MB);
    const saved = await store.put(app, collection, body);
    events.send('data', { app, collection, rev: saved.rev, updatedAt: saved.updatedAt, client: clientOf(req) });
    ok({ rev: saved.rev, updatedAt: saved.updatedAt });
  }

  /** /api/files/<app>[/<folder> | /<path>]. A last segment with a "." names a file; otherwise it is a folder. */
  async function handleFiles(req, res, url, segs, ok, only) {
    const app = appId(segs[0]);
    const rest = segs.slice(1);
    if (!rest.length || !rest[rest.length - 1].includes('.')) {
      const folder = folderName(rest);
      only('GET');
      ok({ app, files: await files.list(app, folder) });
      return;
    }
    const fpath = filePath(rest);
    if (req.method === 'GET') { ok(await orNull(files.read(app, fpath))); return; }
    if (resetting && (req.method === 'PUT' || req.method === 'DELETE')) fail('unavailable', 'Workshop is starting over. This window reloads in a moment.');
    if (req.method === 'PUT') {
      const body = await readJsonBody(req, 64 * MB);
      const saved = await files.put(app, fpath, body);
      events.send('file', { app, path: fpath, mtime: saved.mtime, client: clientOf(req) });
      ok(saved);
      return;
    }
    if (req.method === 'DELETE') {
      const q = url.searchParams.get('mtime');
      if (q !== null && !MTIME_QUERY.test(q)) fail('bad_request', 'mtime must be a whole number of milliseconds.');
      const done = await files.trash(app, fpath, q === null ? null : Number(q));
      events.send('file', { app, path: fpath, mtime: null, client: clientOf(req) });
      ok(done);
      return;
    }
    only('GET', 'PUT', 'DELETE');
  }

  // ---------- start
  const server = http.createServer((req, res) => { handle(req, res); });
  server.headersTimeout = 30000;
  server.requestTimeout = 120000;
  await connectors.load();
  await savedEnv.refresh().catch(e => log.warn(`Could not read saved tokens (${e.message}).`));
  // Tokens pasted into a name field before Settings could save them (config.json must never hold one).
  for (const id of Object.keys(config.connectors || {})) {
    try {
      const view = connectors.configView(id);
      const r = await creds.moveOut(id, view.schema, config.connectors[id].config);
      if (r.moved.length) await commitConfig(() => { config.connectors[id].config = r.value; });
    } catch (e) { log.warn(`Could not check ${id}'s settings for pasted tokens (${e.message}).`); }
  }
  const listenPort = o.port ?? config.port;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(listenPort, '127.0.0.1', resolve); });
  } catch (e) {
    if (e.code === 'EADDRINUSE') {
      const err = new Error(`Port ${listenPort} on 127.0.0.1 is already in use. Workshop may already be running; otherwise change "port" in ${paths.config}.`);
      err.code = 'EADDRINUSE';
      throw err;
    }
    throw e;
  }
  port = server.address().port;
  log.info(`Workshop agent ${VERSION} listening on http://127.0.0.1:${port} (home ${home}, data folder ${dataDir}).`);
  watch.start();
  await connectors.startAll();
  if (o.routines !== false) { routines.start(); prWatch.start(); }

  // Keep the start-at-login launcher in step with the flag, in case config.json was edited by hand or the
  // repo moved since last run. Only acts when the two disagree, so a normal start writes nothing. Gated on
  // manageStartup so running the tests never touches the computer's real login folder.
  if (manageStartup) {
    try {
      const want = config.features.startAtLogin === true;
      if (want !== startAtLoginStatus(loginOpts).installed) {
        const r = await applyStartAtLogin(want, loginOpts);
        if (!r.ok) log.warn(`Could not apply start at login: ${r.error}`);
      }
    } catch (e) { log.warn(`Could not check start at login: ${e.message}`); }
  }

  // Working files are cleaned again every 6 hours while the agent runs (docs/connector.md, ctx.scratch).
  const scratchTimer = setInterval(() => {
    try { for (const rel of cleanScratch(dataDir)) log.info(`Removed working files older than ${SCRATCH_DAYS} days: .scratch/${rel} in the data folder.`); } catch { /* next time */ }
  }, 6 * 3600 * 1000);
  scratchTimer.unref();
  let stopping = null;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    token,
    home,
    dataDir,
    logFile: log.file,
    workMode,
    pinned,
    stop() {
      stopping ??= (async () => {
        routines.stop();
        prWatch.stop();
        savedEnv.stop();
        clearInterval(scratchTimer);
        clearInterval(copyTimer);
        watch.stop();
        events.closeAll();
        await connectors.stopAll();
        const closed = new Promise(r => server.close(r));
        server.closeAllConnections();
        await closed;
        log.info('Workshop agent stopped.');
      })();
      return stopping;
    }
  };
}
