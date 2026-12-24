/**
 * Shows every page in the farmer's language. It watches the page, looks up each English text and
 * swaps it in place, so new pages are translated without extra code.
 *
 * The translations are in src/i18n/pages. A farm name, an amount or anything else the farmer typed is
 * not in that list and stays as it is. Nothing is sent to a server.
 *
 * To keep a part of the page as it is, put translate="no" on it.
 */
import { isLangCode, languageInfo, type LangCode } from '@/lib/languages';

const ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt'];
const SKIPPED = 'script, style, textarea, code, [translate="no"], [contenteditable="true"]';

type Dictionary = Record<string, string>;

/** Written by hand and part of the app, so a page is translated at once and without a server. */
const PAGES: Partial<Record<LangCode, () => Promise<{ default: Dictionary }>>> = {
  hi: () => import('@/i18n/pages/hi.json'),
  mr: () => import('@/i18n/pages/mr.json'),
};

export interface Lookup {
  /** The text in the list, with {0}, {1}… for the values. */
  key: string;
  values: string[];
}

/** Finds the text of the app behind what is on the screen. */
export function createMatcher(texts: readonly string[]): (shown: string) => Lookup | null {
  const exact = new Set(texts.filter((text) => !/\{\d+\}/.test(text)));
  const patterns = texts
    .filter((text) => /\{\d+\}/.test(text))
    // The text with the most fixed words fits best.
    .sort((a, b) => b.replace(/\{\d+\}/g, '').length - a.replace(/\{\d+\}/g, '').length)
    .map((key) => ({
      key,
      regex: new RegExp(`^${key.split(/\{\d+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)')}$`, 's'),
    }));
  const known = new Map<string, Lookup | null>();
  return (shown) => {
    if (exact.has(shown)) return { key: shown, values: [] };
    let result = known.get(shown);
    if (result === undefined) {
      result = null;
      for (const { key, regex } of patterns) {
        const match = regex.exec(shown);
        if (match) {
          result = { key, values: match.slice(1) };
          break;
        }
      }
      if (known.size > 5000) known.clear();
      known.set(shown, result);
    }
    return result;
  };
}

let language: LangCode = 'en';
let match: ((shown: string) => Lookup | null) | null = null;
let dictionary: Dictionary = {};
let observer: MutationObserver | null = null;
/** What the app wrote and what is shown instead, for each text and attribute that was changed. */
const changed = new Map<Text | Element, Map<string, { source: string; shown: string }>>();

const isEnglish = () => language === 'en';

/** The translation, or null when there is none and the text stays English. */
function find(source: string): string | null {
  if (!match || isEnglish()) return null;
  const text = source.replace(/\s+/g, ' ').trim();
  if (!/\p{Script=Latin}{2}/u.test(text)) return null;
  const lookup = match(text);
  if (!lookup) return null;
  const translated = dictionary[lookup.key];
  if (translated === undefined) return null;
  // A value can be a text of the app itself, such as a crop name.
  const filled = translated.replace(/\{(\d+)\}/g, (_, i) => {
    const value = lookup.values[Number(i)] ?? '';
    return (match?.(value.trim())?.values.length === 0 ? find(value) : null) ?? value;
  });
  const [before] = /^\s*/.exec(source)!;
  const [after] = /\s*$/.exec(source)!;
  return before + filled + after;
}

/** For text that is spoken or sent, not shown. Falls back to the English text. */
export function translateNow(text: string): { text: string; language: LangCode } {
  const translated = find(text);
  return translated === null ? { text, language: 'en' } : { text: translated, language };
}

function apply(owner: Text | Element, slot: string, current: string, write: (value: string) => void) {
  const slots = changed.get(owner);
  const known = slots?.get(slot);
  // `shown` is our own work; anything else is a new text from the app.
  const source = known && known.shown === current ? known.source : current;
  const next = find(source);
  if (next === null || next === source) {
    if (known) {
      slots!.delete(slot);
      if (known.shown === current) write(source);
    }
    return;
  }
  if (slots) slots.set(slot, { source, shown: next });
  else changed.set(owner, new Map([[slot, { source, shown: next }]]));
  if (next !== current) write(next);
}

function visitText(node: Text) {
  if (node.parentElement?.closest(SKIPPED)) return;
  apply(node, 'text', node.data, (value) => {
    node.data = value;
  });
}

function visitAttributes(element: Element) {
  // A text field is not translated inside, but its placeholder is.
  if (element.closest('[translate="no"]')) return;
  for (const name of ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (value) apply(element, name, value, (next) => element.setAttribute(name, next));
  }
}

function visit(root: Node) {
  if (root instanceof Text) return visitText(root);
  if (!(root instanceof Element)) return;
  visitAttributes(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (walker.currentNode instanceof Text) visitText(walker.currentNode);
    else visitAttributes(walker.currentNode as Element);
  }
}

function visitPage() {
  for (const owner of changed.keys()) if (!owner.isConnected) changed.delete(owner);
  visit(document.body);
}

function watch() {
  observer ??= new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'characterData') visitText(change.target as Text);
      else if (change.type === 'attributes') visitAttributes(change.target as Element);
      else change.addedNodes.forEach(visit);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
}

export async function setPageLanguage(code: string): Promise<void> {
  language = isLangCode(code) ? code : 'en';
  const { locale } = languageInfo(language);
  document.documentElement.lang = locale;
  if (isEnglish()) {
    observer?.disconnect();
    visitPage();
    return;
  }
  const asked = language;
  const [texts, { UI_TEXT }] = await Promise.all([PAGES[asked]!(), import('../../server/src/modules/translate/uiText')]);
  // Another language may have been chosen while this one was loading.
  if (asked !== language) return;
  dictionary = texts.default;
  match ??= createMatcher(UI_TEXT);
  watch();
  visitPage();
}
