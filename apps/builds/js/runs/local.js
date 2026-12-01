/* Dispatch: view prefs kept in this browser only. Today that is the project filter on Work. Projects and
   which run is in which live in the opencode connector (.work/_dashboard/projects.json), because agents need them.

   Shape (localStorage "builds.runs.view"): { v: 2, project: "all" | "<project id>", lanes: "ledger" | "floor" | "list", hideSetup: boolean } (lanes: Builds 6.4.0; "list" is the List of rows since 6.7.0, and 6.6's "rows" reads as "list"; Builds 7.0.0 added "ledger", the default, and v: 2. A stored "floor" without v: 2 was only the old default, so it reads as "ledger"; hideSetup hides every onboarding section, Getting set up and New lines, until Settings' "Show tips again")

   Builds 1.x kept sidebar folders, pins and collapsed groups under "builds.runs.sidebar". Builds 2.0 has no
   sidebar, so loadView removes that key once. Pure functions take and return the prefs; main.js loads and saves. */
export const VIEW_KEY = 'builds.runs.view';
export const OLD_KEY = 'builds.runs.sidebar';

export function emptyView() { return { v: 2, project: 'all', lanes: 'ledger', hideSetup: false }; }

/** Clean whatever was stored (another version, a hand edit) into the current shape. */
export function cleanView(raw) {
  const out = emptyView();
  if (raw && typeof raw === 'object' && typeof raw.project === 'string' && /^[\w-]{1,64}$/.test(raw.project)) out.project = raw.project;
  if (raw && typeof raw === 'object' && ['list', 'rows'].includes(raw.lanes)) out.lanes = 'list';
  else if (raw && typeof raw === 'object' && raw.v === 2 && raw.lanes === 'floor') out.lanes = 'floor';
  if (raw && typeof raw === 'object' && raw.hideSetup === true) out.hideSetup = true;
  return out;
}

/** Read the prefs from a Storage-like object. Never throws: blocked storage gives the defaults. */
export function loadView(store) {
  try { if (store.getItem(OLD_KEY) != null && store.removeItem) store.removeItem(OLD_KEY); } catch (e) { /* blocked */ }
  try { return cleanView(JSON.parse(store.getItem(VIEW_KEY) || 'null')); } catch (e) { return emptyView(); }
}
export function saveView(store, view) {
  try { store.setItem(VIEW_KEY, JSON.stringify(cleanView(view))); return true; } catch (e) { return false; }
}

/** A project that is gone (deleted elsewhere) falls back to all projects. Returns true when it changed. */
export function pruneView(view, projectIds) {
  if (view.project === 'all' || projectIds.has(view.project)) return false;
  view.project = 'all';
  return true;
}
