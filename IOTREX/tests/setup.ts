// Node 25+ defines its own (empty) localStorage, which hides the one from jsdom.
const { window: browser } = (globalThis as unknown as { jsdom: { window: Window & typeof globalThis } }).jsdom;
for (const key of ['localStorage', 'Storage'] as const) {
  Object.defineProperty(globalThis, key, { value: browser[key], configurable: true });
}

export {};
