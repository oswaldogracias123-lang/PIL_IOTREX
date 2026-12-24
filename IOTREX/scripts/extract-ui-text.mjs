/**
 * Collects the English text the app can show and writes it to server/src/modules/translate/uiText.ts.
 * Only text in that list is ever translated, so names and numbers a farmer typed are never sent out.
 *
 *   npm run i18n:extract            rewrite the list
 *   npm run i18n:extract -- --check fail when the list is out of date
 *
 * Values inside a sentence become {0}, {1}…
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'src');
const target = path.join(root, 'server/src/modules/translate/uiText.ts');

/** JSX attributes that hold text a person reads or hears. All others (className, to, d…) are skipped. */
const TEXT_ATTRIBUTES = /^(title|label|placeholder|alt|aria-label|description|subtitle|name|unit|badge|explanation|emptyMessage|message|text|heading|body|hint|help|caption|action\w*|\w+(Label|Title|Text|Message|Description|Subtitle))$/;
const SKIPPED_CALLS = /^(cn|clsx|cva|fetch|require|navigate|t|includes|startsWith|endsWith|getItem|setItem|removeItem|addEventListener|removeEventListener|querySelector|getElementById|createElement|error|warn|log|split|join|replace|match|test)$/;

const found = new Set();
const clean = (text) => text.replace(/\s+/g, ' ').trim();
const words = (text) => text.replace(/\{\d+\}/g, ' ').match(/\p{L}{2,}/gu) ?? [];

function add(raw, isDisplayed) {
  // i18next writes values as {{name}}.
  let index = 0;
  const text = clean(raw.replace(/\{\{\w+\}\}/g, () => `{${index++}}`));
  if (text.length > 600 || words(text).length === 0) return;
  // Other languages are translated by hand already.
  if (/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text)) return;
  if (/^(https?:|[./#@])|^[\w-]+\.\w+$|=>|;|[{}](?!\d|$|\D)|_[a-z]|^[A-Z0-9_]+_[A-Z0-9_]+$/.test(text)) return;
  if (!isDisplayed) {
    if (!/^[“"'(₹{]*\d*\s*\p{Lu}/u.test(text)) return;
    if (/^[a-z]+[A-Z]|^[A-Z]\w*[a-z][A-Z]\w*$/.test(text)) return;
    // Codes such as GREEN or INR; real labels in capitals are JSX text.
    if (/^[A-Z0-9]+$/.test(text)) return;
  }
  // A value with hardly any text around it would match almost everything.
  if (/\{\d+\}/.test(text) && words(text).join('').length < 4) return;
  found.add(text);
}

function decode(text) {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', rarr: '→', larr: '←', deg: '°', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
  return text.replace(/&(\w+);/g, (all, name) => names[name] ?? all);
}

/** Decides from where a string stands in the code whether it can reach the screen. */
function placeOf(node) {
  let child = node;
  for (let p = node.parent; p; child = p, p = p.parent) {
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isCaseClause(p) || ts.isElementAccessExpression(p) || ts.isExternalModuleReference(p)) return 'code';
    if (ts.isPropertyAssignment(p) && (p.name === child || /^(recordedBy|id|key|className|color)$/.test(p.name.getText()))) return 'code';
    if (ts.isBinaryExpression(p) && /^[=!<>]/.test(p.operatorToken.getText()) && p.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return 'code';
    if (ts.isConditionalExpression(p) && p.condition === child) return 'code';
    if (ts.isCallExpression(p) && p.expression !== child) {
      const name = ts.isPropertyAccessExpression(p.expression) ? p.expression.name.text : p.expression.getText();
      if (SKIPPED_CALLS.test(name)) return 'code';
    }
    if (ts.isJsxAttribute(p)) return TEXT_ATTRIBUTES.test(p.name.getText()) ? 'shown' : /^(className|style|id|key|to|href|src|type|value|d|fill|stroke|viewBox|dataKey|variant|size)$/.test(p.name.getText()) ? 'code' : 'maybe';
    if (ts.isJsxExpression(p) && !ts.isJsxAttribute(p.parent)) return 'shown';
    if (ts.isFunctionLike(p) || ts.isSourceFile(p)) return 'maybe';
  }
  return 'maybe';
}

function visit(node) {
  if (ts.isJsxText(node)) add(decode(node.text), true);
  else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    const place = placeOf(node);
    if (place !== 'code') add(node.text, place === 'shown');
  } else if (ts.isTemplateExpression(node)) {
    const place = placeOf(node);
    if (place !== 'code') add(node.head.text + node.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(''), place === 'shown');
  }
  ts.forEachChild(node, visit);
}

/** Shown on the screen, but the rules above cannot tell them from code, or the map library writes them. */
for (const text of [
  '{0} active', '{0} harvest sale', '{0} expense entry', 'Estimated heat stress (weather-based)', '{0} harvest sales', '{0} field activities logged',
  '1. Select Farm', '2. Adjust 4 Corners', '3. Divide Zones', '4. Sensors & Actuators', '5. Farm & Farmer KYC', '6. Confirm & Lock',
  'Zoom in', 'Zoom out', 'Drag to rotate map, click to reset north',
]) found.add(text);

const files = readdirSync(src, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')).sort();
for (const file of files) {
  visit(ts.createSourceFile(file, readFileSync(path.join(src, file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
}

const output = `// Written by scripts/extract-ui-text.mjs. Do not edit; run "npm run i18n:extract" after changing texts.
export const UI_TEXT: readonly string[] = ${JSON.stringify([...found].sort(), null, 2)};
`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== output) {
    console.error('The list of texts to translate is out of date. Run: npm run i18n:extract');
    process.exit(1);
  }
} else {
  writeFileSync(target, output);
  console.log(`${found.size} texts written to ${path.relative(root, target)}`);
}
