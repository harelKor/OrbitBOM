// Where the Onshape panel's cookie goes and is accepted (plan/panel-signin.md). Plain functions
// with no Node imports: used by the proxy, the server and the panel's fetch patch in the browser.

// The panel's pages (server actions post to them too) and its own API.
export const PANEL_COOKIE_PATHS = ["/onshape/panel", "/api/panel"] as const;
// The panel reaches the shared API routes its components call through here:
// /api/panel/x/robots/<id>/model → /api/robots/<id>/model (the proxy checks the list,
// next.config.ts rewrites it).
export const PANEL_VIA = "/api/panel/x/";
// The panel's own routes (src/app/api/panel/). A new one answers 404 until it's added here.
export const PANEL_OWN = ["/api/panel/login", "/api/panel/logout", "/api/panel/version", "/api/panel/live", "/api/panel/links", "/api/panel/neighbours"];
// The scope mark the proxy sets on panel requests (value: `panelScopeToken()`).
export const PANEL_SCOPE_HEADER = "x-orbit-panel-scope";

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

// Requests the panel cookie counts for.
export const inPanelScope = (path: string) => PANEL_COOKIE_PATHS.some((p) => under(path, p));

// The API routes (after /api/) the panel's pages and shared components call: Update system's
// windows (preview, update cost, CAD preview, part data, what the shop has now, the model build and
// pictures), comments
// (version, snips, Onshape versions), a part's own window, Insert's 3D view and the Basepart's Geometry. A new fetch from
// a panel page to another route answers 404 until it's added here. client-error: a page of it crashed.
const PANEL_API: RegExp[] = [
  /^robots\/[\w-]+\/(model|model\/version|cad-preview|cad-preview\/whole|pictures|comments)$/,
  /^systems\/[\w-]+\/(part-data|preview|onshape-versions)$/,
  /^onshape\/(update-cost|sketches)$/,
  /^fab-now$/,
  /^parts\/[\w-]+\/(model|flat|story|qa|collision|export|released-by|note-photo|drawing|drawing\/body|drawing\/lock|drawing\/picture)$/,
  /^files\/[\w-]+$/,
  /^(materials|places|inventory\/search)$/,
  /^reads\/(loadPartWindow|inventoryPicker|partReviewState|partIssues|materialPopup|stickerDrafts|loadItemHistory|takeOptions)$/,
  /^members\/[\w-]+\/photo$/,
  /^review-snips$/,
  /^client-error$/,
];

// The real route for /api/panel/x/<route>, or null when the panel may not call it.
export function panelApiTarget(path: string): string | null {
  if (!path.startsWith(PANEL_VIA)) return null;
  const rest = path.slice(PANEL_VIA.length);
  if (rest.split("/").some((s) => s === "" || s === "." || s === "..")) return null;
  return PANEL_API.some((r) => r.test(rest)) ? `/api/${rest}` : null;
}

// The panel's fetch patch: a same-origin /api/<route> the panel may call, as its /api/panel/x/
// path (query kept); anything else unchanged.
export function viaPanel(pathAndQuery: string): string {
  if (!pathAndQuery.startsWith("/api/") || pathAndQuery.startsWith("/api/panel/")) return pathAndQuery;
  const cut = pathAndQuery.search(/[?#]/);
  const path = cut < 0 ? pathAndQuery : pathAndQuery.slice(0, cut);
  const via = PANEL_VIA + path.slice("/api/".length);
  return panelApiTarget(via) ? via + (cut < 0 ? "" : pathAndQuery.slice(cut)) : pathAndQuery;
}
