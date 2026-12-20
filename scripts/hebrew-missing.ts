// npm run hebrew:missing [-- --area <name>] [--json] [--all]
// Lists the app's own English text that src/config/hebrew.ts doesn't translate yet (Hebrew mode,
// plan/hebrew-mode.md). It reads src/ with TypeScript's parser and pulls out JSX text, text
// attributes (title, placeholder, aria-label, labels…), toasts, server messages ({ error: "…" })
// and template strings (`${n} parts` → "{n} parts"). Rough on purpose: it finds most of it, and a
// missing word is never a failing check (new features may ship in English first).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { HEBREW } from "../src/config/hebrew";
import { createTranslator } from "../src/lib/hebrew/translate";

const ROOT = join(__dirname, "..");
const SRC = join(ROOT, "src");
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const areaArg = args.includes("--area") ? args[args.indexOf("--area") + 1] : null;

// English that stays English on purpose: MCP text (members' own Claude reads it), the Onshape
// panel, drawing sheets, sandboxes, the database and tests.
const SKIP_DIRS = ["lib/mcp", "app/onshape", "app/dev", "lib/drawing", "db", "lib/hebrew", "app/api/mcp"];
// config/inventory.ts only seeds the categories, which are team data once in the database.
const SKIP_FILES = [/\.test\.tsx?$/, /config[\\/](inventory|drawings|printMaterials)\.ts$/, /config[\\/]hebrew\.ts$/, /\.d\.ts$/];

// Which pass of the plan a file belongs to.
const AREAS: [string, RegExp][] = [
  ["shell", /^(components\/(shell|ui|tutorials|actions)\/|components\/[A-Z]\w+\.tsx$|app\/(layout|error|global-error|not-found)\.tsx|app\/(login|pending|invite|go|auth)\/|app\/\(app\)\/(layout|error|loading|page)\.tsx|app\/\(app\)\/(tutorials|reviews|ai-logs|groups)\/)/],
  ["config", /^config\//],
  ["fab", /^components\/fab\//],
  ["inventory", /^(components\/(inventory|rawStock|map|storage)\/|app\/\(app\)\/inventory\/)/],
  ["cots", /^(components\/cots\/|app\/\(app\)\/cots\/)/],
  ["assembly", /^(components\/assembly\/|app\/\(app\)\/robots\/\[id\]\/assembly\/)/],
  ["cad", /^(components\/(review|viewer|check|drawing|versions)\/|app\/\(app\)\/robots\/\[id\]\/cad-review\/)/],
  ["settings", /^(components\/(settings|teams|naming)\/|app\/\(app\)\/(settings|members|profile)\/)/],
  ["bom", /^(components\/(bom|dashboard|factory|qa)\/|app\/\(app\)\/robots\/)/],
  ["server", /^(lib\/|app\/api\/|app\/\(app\)\/[\w-]+\.ts$|app\/\(app\)\/.*actions\.ts$)/],
];
const areaOf = (rel: string) => AREAS.find(([, re]) => re.test(rel))?.[0] ?? "other";

// Attributes that never hold words.
const CODE_ATTRS = new Set(["className", "class", "href", "src", "key", "id", "type", "name", "role", "method", "rel", "target", "style", "d", "fill", "stroke", "viewBox", "accept", "autoComplete", "inputMode", "pattern", "htmlFor", "form", "dir", "lang", "tabIndex", "variant", "size", "tone", "icon", "kind", "mode", "side", "align", "color", "as", "value", "defaultValue", "data-testid", "points", "transform", "xmlns", "strokeWidth", "strokeLinecap", "strokeLinejoin", "fillRule", "clipRule", "capture", "enterKeyHint", "translate", "sizes", "media", "download", "prefetch", "scroll", "slot", "shape", "place", "position", "status", "state", "field", "sort", "path", "url", "query", "hash", "cols", "rows", "width", "height", "min", "max", "step", "spellCheck", "autoCapitalize", "autoCorrect", "loading", "decoding", "crossOrigin", "referrerPolicy", "sandbox", "allow", "frameBorder", "encType", "wrap"]);
// Object properties and call names whose strings reach the screen.
const UI_PROPS = new Set(["label", "title", "error", "message", "hint", "text", "body", "description", "placeholder", "heading", "help", "tip", "empty", "confirm", "ok", "okLabel", "confirmLabel", "cancelLabel", "summary", "caption", "subtitle", "short", "long", "tooltip", "detail", "reason", "warning", "info", "done", "success", "note", "aria", "verb", "noun", "plural", "singular", "action", "name", "blurb", "what", "why", "question", "answer", "button", "busy", "pending", "doneLabel", "busyLabel", "emptyText", "header", "sub", "lead", "status"]);
const UI_CALLS = new Set(["toast", "setError", "setMessage", "setStatus", "setNote", "setHint", "setInfo", "setWarning", "alert", "prompt", "confirm", "ask", "fail", "notice", "he", "Error", "setBusy", "setTitle", "setLabel", "setText", "setDone", "say", "report"]);

// JSX text keeps its entities; the page shows the characters.
const ENTITIES: Record<string, string> = { apos: "'", quot: '"', amp: "&", lt: "<", gt: ">", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", hellip: "…", times: "×", larr: "←", rarr: "→", uarr: "↑", darr: "↓", middot: "·", bull: "•", deg: "°", plusmn: "±", copy: "©" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? all)));

const looksLikeText = (s: string, fromJsx: boolean) => {
  const t = s.trim();
  if (/^[Mm]\s?[\d.-]/.test(t)) return false; // svg path
  if (!/[A-Z]/.test(t) && t.split(" ").every((w) => /^[a-z0-9:[\]/.%!-]+$/.test(w)) && t.split(" ").some((w) => /[-:[]/.test(w))) return false; // class names
  if (!/[A-Za-z].*[A-Za-z]/.test(t) && !/^[A-Za-z]$/.test(t)) return false;
  if (fromJsx) return true;
  if (/^(https?:|\/|\.|#|@|mailto:)/.test(t)) return false;
  if (/[_{}<>=;`\\]|=>|\$\(/.test(t)) return false;
  if (/^[a-z]+[A-Z]\w*$/.test(t)) return false; // camelCase
  if (/^[a-z0-9]+([-.:][a-z0-9]+)+$/i.test(t) && !t.includes(" ")) return false; // kebab / ids / dotted
  if (/\b[a-z-]+:[a-z]/.test(t)) return false; // tailwind variants
  if (/^[a-z]/.test(t) && !t.includes(" ")) return false; // a lower-case single word is a key
  if (/^[A-Z0-9_]+$/.test(t) && t.length > 1 && !t.includes(" ")) return /^[A-Z]{2,5}$/.test(t) && false;
  return /[a-z]/.test(t) || t.includes(" ");
};

type Found = { text: string; file: string; line: number };
const found: Found[] = [];
const add = (text: string, sf: ts.SourceFile, node: ts.Node, fromJsx = false) => {
  const t = (fromJsx ? decode(text) : text).replace(/\s+/g, " ").trim();
  // A template's {n} / {x} stand for values, not code: judge the words around them.
  if (!t || !looksLikeText(t.replace(/\{[nx]\}/g, "Zq"), fromJsx)) return;
  found.push({ text: t, file: relative(SRC, sf.fileName).split(sep).join("/"), line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 });
};

const NUMERIC = /^(n|m|i|count|total|length|size|num|done|left|amount|qty|quantity|\w*(Count|Total|Length|Size|Num|Qty|Left)|.*\.(length|size)|Math\.\w+\(.*\)|.*\.toFixed\(.*\)|\d+)$/;
// A template literal as one or more patterns: `${n} part${n === 1 ? "" : "s"}` → "{n} part", "{n} parts".
function templateTexts(node: ts.TemplateExpression): string[] {
  let outs = [node.head.text];
  for (const span of node.templateSpans) {
    let e: ts.Expression = span.expression;
    while (ts.isParenthesizedExpression(e)) e = e.expression;
    let pieces: string[];
    if (ts.isConditionalExpression(e) && ts.isStringLiteralLike(e.whenTrue) && ts.isStringLiteralLike(e.whenFalse)) pieces = [e.whenTrue.text, e.whenFalse.text];
    else pieces = [NUMERIC.test(e.getText()) ? "{n}" : "{x}"];
    outs = outs.flatMap((o) => pieces.map((p) => o + p + span.literal.text)).slice(0, 8);
  }
  return outs;
}

// Walks up through ?:, ||, ??, (), + and arrays to the place that decides whether it's shown.
function context(node: ts.Node): ts.Node | undefined {
  let p = node.parent;
  while (p && (ts.isConditionalExpression(p) || ts.isParenthesizedExpression(p) || ts.isBinaryExpression(p) || ts.isArrayLiteralExpression(p) || ts.isAsExpression(p) || ts.isSatisfiesExpression(p) || ts.isTemplateSpan(p) || ts.isTemplateExpression(p))) p = p.parent;
  return p;
}
const calleeName = (c: ts.CallExpression | ts.NewExpression) => {
  const e = c.expression;
  return ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : "";
};

function shown(node: ts.Node, sf: ts.SourceFile, tsx: boolean): boolean {
  const p = context(node);
  if (!p) return false;
  if (ts.isJsxExpression(p)) {
    const attr = p.parent;
    if (ts.isJsxAttribute(attr)) return !CODE_ATTRS.has(attr.name.getText(sf)) && !attr.name.getText(sf).startsWith("on");
    return true; // {"text"} as a child
  }
  if (ts.isJsxAttribute(p)) return !CODE_ATTRS.has(p.name.getText(sf));
  if (ts.isPropertyAssignment(p)) return UI_PROPS.has(p.name.getText(sf).replace(/["']/g, ""));
  if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
    const name = calleeName(p);
    if (name === "Error") return tsx;
    return UI_CALLS.has(name);
  }
  if (ts.isReturnStatement(p) || ts.isArrowFunction(p)) return tsx;
  if (ts.isVariableDeclaration(p)) return tsx && /^[A-Z]/.test((node as ts.StringLiteral).text ?? "");
  return false;
}

function visit(sf: ts.SourceFile, tsx: boolean) {
  const walk = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(console|log|logger)$/.test(node.expression.expression.getText(sf))) return;
    if (ts.isJsxText(node)) add(node.text, sf, node, true);
    else if (ts.isJsxElement(node)) {
      // An element's children as one phrase: "Delete {n} parts".
      const kids = node.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()));
      if (kids.length > 1 && kids.some((c) => ts.isJsxText(c)) && kids.every((c) => ts.isJsxText(c) || (ts.isJsxExpression(c) && c.expression && !ts.isJsxElement(c.expression)))) {
        const piece = (c: ts.JsxChild) => {
          if (ts.isJsxText(c)) return decode(c.text);
          const e = (c as ts.JsxExpression).expression!;
          return ts.isStringLiteralLike(e) ? e.text : NUMERIC.test(e.getText(sf)) ? "{n}" : "{x}";
        };
        const text = kids.map(piece).join("");
        if (text.includes("{")) add(text, sf, node, true);
      }
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (shown(node, sf, tsx)) add(node.text, sf, node);
    } else if (ts.isTemplateExpression(node)) {
      if (shown(node, sf, tsx)) for (const t of templateTexts(node)) add(t, sf, node);
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    const rel = relative(SRC, p).split(sep).join("/");
    if (statSync(p).isDirectory()) return SKIP_DIRS.some((d) => rel === d || rel.startsWith(d + "/")) ? [] : files(p);
    return /\.tsx?$/.test(f) && !SKIP_FILES.some((re) => re.test(p)) ? [p] : [];
  });
}

for (const f of files(SRC)) {
  const tsx = f.endsWith(".tsx");
  visit(ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS), tsx);
}

const translate = createTranslator(HEBREW);
const KEEP = new Set(["CAD", "BOM", "Onshape", "COTS", "CNC", "Fab", "OrbitParts", "Basepart", "Final", "STEP", "DXF", "STL", "PDF", "CSV", "Gemini", "Claude", "MCP", "Robot", "Shift", "Ctrl", "Enter", "Esc", "JPEG", "PNG", "JSON", "Serper", "Lens", "Google", "Chrome", "Safari", "Edge", "Markdown", "zip"]);
// A pattern's sample: placeholders filled in, so the list's own patterns are what's tested.
// Text with placeholders counts only when a pattern of its own shape is listed: a looser one
// ("{x} released") could match it on screen with the wrong words.
const shape = (s: string) => s.replace(/\{[a-z][a-z0-9]*\}/g, "{}");
const shapes = new Set(Object.keys(HEBREW.patterns).map(shape));
const covered = (text: string) => {
  if (HEBREW.exact[text] != null || HEBREW.patterns[text] != null) return true;
  if (text.includes("{")) return shapes.has(shape(text));
  const sample = text.replace(/\{n\}/g, "3").replace(/\{x\}/g, "Zq");
  const out = translate(sample);
  if (out == null) return false;
  // Matched only by a loose pattern that kept its own English ("Already on the shelf" by
  // "{x} on the shelf"): not really covered. Words kept English on purpose don't count.
  const kept = (out.match(/[A-Za-z]{3,}/g) ?? []).filter((w) => !KEEP.has(w) && w !== "Zq");
  return kept.length === 0 || /[A-Z]{2}|\d/.test(text);
};

const byText = new Map<string, { area: string; where: string; count: number }>();
for (const f of found) {
  const area = areaOf(f.file);
  const prev = byText.get(f.text);
  if (prev) prev.count++;
  else byText.set(f.text, { area, where: `${f.file}:${f.line}`, count: 1 });
}
const rows = [...byText]
  .filter(([text, r]) => (flag("--all") || !covered(text)) && (!areaArg || r.area === areaArg))
  .sort((a, b) => a[1].area.localeCompare(b[1].area) || a[0].localeCompare(b[0]));

if (flag("--json")) console.log(JSON.stringify(rows.map(([text, r]) => ({ text, ...r })), null, 1));
else {
  for (const [text, r] of rows) console.log(`${r.area}\t${JSON.stringify(text)}\t${r.where}`);
  const areas = new Map<string, number>();
  for (const [, r] of rows) areas.set(r.area, (areas.get(r.area) ?? 0) + 1);
  console.log(`\n${rows.length} ${flag("--all") ? "strings" : "not in src/config/hebrew.ts"}: ${[...areas].map(([a, n]) => `${a} ${n}`).join(", ")}`);
}
