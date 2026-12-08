/* Dispatch: view prefs kept in this browser only. Today that is the project filter on Work. Projects and
   which run is in which live in the opencode connector (.work/_dashboard/projects.json), because agents need them.

   Shape (localStorage "builds.runs.view"): { v: 2, project: "all" | "<project id>", lanes: "ledger", hideSetup: boolean, sideW: number, sideWide: boolean } (lanes: the Ledger is the only view since Builds 8.0.0, so a stored "floor" or "list" reads as "ledger"; hideSetup hides Getting set up (onboarding runs are in the list since Builds 9.0.0) until Settings' "Show tips again"; sideW and sideWide: the Ledger details panel's width and expanded state)

   Builds 1.x kept sidebar folders, pins and collapsed groups under "builds.runs.sidebar". Builds 2.0 has no
   sidebar, so loadView removes that key once. Pure functions take and return the prefs; main.js loads and saves. */
export const VIEW_KEY = 'builds.runs.view';
export const OLD_KEY = 'builds.runs.sidebar';

export function emptyView() { return { v: 2, project: 'all', lanes: 'ledger', hideSetup: false, sideW: 0, sideWide: false }; }

/** The Ledger's details panel (Builds 8.5.0): its dragged width in px (0: the default, about half the page) and
 *  whether it is expanded over the timeline. */
export const SIDE_MIN = 320, SIDE_MAX = 2400;

/** Clean whatever was stored (another version, a hand edit) into the current shape. */
export function cleanView(raw) {
  const out = emptyView();
  if (raw && typeof raw === 'object' && typeof raw.project === 'string' && /^[\w-]{1,64}$/.test(raw.project)) out.project = raw.project;
  if (raw && typeof raw === 'object' && raw.hideSetup === true) out.hideSetup = true;
  if (raw && typeof raw === 'object' && Number.isFinite(raw.sideW) && raw.sideW >= SIDE_MIN) out.sideW = Math.min(SIDE_MAX, Math.round(raw.sideW));
  if (raw && typeof raw === 'object' && raw.sideWide === true) out.sideWide = true;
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
