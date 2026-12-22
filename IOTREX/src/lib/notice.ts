const NOTICE_EVENT = 'iotrex:notice';

export interface Notice {
  tone: 'info' | 'error';
  text: string;
}

/** Shows a message in the app shell; it stays visible when the page changes. */
export function showNotice(notice: Notice) {
  window.dispatchEvent(new CustomEvent<Notice>(NOTICE_EVENT, { detail: notice }));
}

export function onNotice(listener: (notice: Notice) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<Notice>).detail);
  window.addEventListener(NOTICE_EVENT, handler);
  return () => window.removeEventListener(NOTICE_EVENT, handler);
}
