/**
 * Shows every page in the farmer's language. It watches the page, looks up each English text and
 * swaps it in place, so new pages are translated without extra code.
 *
 * Only texts from the app's own list are looked up or sent to the server. A farm name, an amount or
 * anything else the farmer typed is not in that list and stays as it is, on this device.
 *
 * To keep a part of the page as it is, put translate="no" on it.
 */
import { apiRequest } from '@/lib/apiClient';
import { nextBatch } from '../../server/src/modules/translate/batch';
import { isLangCode, languageInfo, type LangCode } from '@/lib/languages';

const STORAGE_PREFIX = 'iotrex_translations_';
const ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt'];
const SKIPPED = 'script, style, textarea, code, [translate="no"], [contenteditable="true"]';
const COLLECT_MS = 120;
const RETRY_AFTER_MS = 60_000;
/** The server may be busy with the texts of another farmer first. What it finishes later is saved there. */
const REQUEST_TIMEOUT_MS = 90_000;

type Dictionary = Record<string, string>;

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
let timer = 0;
let isRequesting = false;
let pausedUntil = 0;
const wanted = new Set<string>();
const requested = new Set<string>();
/** What the app wrote and what is shown instead, for each text and attribute that was changed. */
const changed = new Map<Text | Element, Map<string, { source: string; shown: string }>>();

const isEnglish = () => language === 'en';

/** The translation, or null while it is not known. Then the missing texts are asked for. */
function find(source: string): string | null {
  if (!match || isEnglish()) return null;
  const text = source.replace(/\s+/g, ' ').trim();
  if (!/\p{Script=Latin}{2}/u.test(text)) return null;
  const lookup = match(text);
  if (!lookup) return null;
  const translated = dictionary[lookup.key];
  if (translated === undefined) {
    if (!requested.has(lookup.key)) wanted.add(lookup.key);
    return null;
  }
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
  schedule();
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
  schedule();
}

function schedule() {
  if (wanted.size === 0 || timer || isRequesting) return;
  timer = window.setTimeout(() => {
    timer = 0;
    if (wanted.size > 0) void request();
  }, Math.max(COLLECT_MS, pausedUntil - Date.now()));
}

async function request() {
  const asked = language;
  const texts = nextBatch([...wanted]);
  texts.forEach((text) => {
    wanted.delete(text);
    requested.add(text);
  });
  isRequesting = true;
  const res = await apiRequest<{ texts: Dictionary; problem: string | null }>('/translate', {
    method: 'POST',
    body: JSON.stringify({ language: asked, texts }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  isRequesting = false;
  if (asked !== language) {
    schedule();
    return;
  }
  const received = res.data?.texts ?? {};
  if (!res.success || res.data?.problem) {
    // Try again later. Without a server the app simply stays in English.
    pausedUntil = Date.now() + RETRY_AFTER_MS;
    texts.filter((text) => !(text in received)).forEach((text) => {
      requested.delete(text);
      wanted.add(text);
    });
  }
  if (Object.keys(received).length > 0) {
    Object.assign(dictionary, received);
    try {
      localStorage.setItem(STORAGE_PREFIX + asked, JSON.stringify(dictionary));
    } catch {
      // Storage is full: the texts are fetched again next time.
    }
    visitPage();
  }
  schedule();
}

function loadSaved(code: LangCode): Dictionary {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_PREFIX + code) ?? '{}');
    if (saved && typeof saved === 'object' && Object.values(saved).every((v) => typeof v === 'string')) return saved as Dictionary;
  } catch {
    // Unreadable: start again.
  }
  return {};
}

function watch() {
  observer ??= new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'characterData') visitText(change.target as Text);
      else if (change.type === 'attributes') visitAttributes(change.target as Element);
      else change.addedNodes.forEach(visit);
    }
    schedule();
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
}

export async function setPageLanguage(code: string): Promise<void> {
  language = isLangCode(code) ? code : 'en';
  const { locale, script } = languageInfo(language);
  document.documentElement.lang = locale;
  document.documentElement.toggleAttribute('data-rtl-text', script === 'Perso-Arabic');
  wanted.clear();
  requested.clear();
  pausedUntil = 0;
  window.clearTimeout(timer);
  timer = 0;
  if (isEnglish()) {
    observer?.disconnect();
    visitPage();
    return;
  }
  dictionary = loadSaved(language);
  if (!match) {
    const { UI_TEXT } = await import('../../server/src/modules/translate/uiText');
    match ??= createMatcher(UI_TEXT);
    // Another language may have been chosen while the list was loading.
    if (isEnglish()) return;
  }
  watch();
  visitPage();
}
