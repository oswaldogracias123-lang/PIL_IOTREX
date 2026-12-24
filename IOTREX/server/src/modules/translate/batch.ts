/** Shared with the web app, so that one request of the app is one request to Gemini. */
const MAX_TEXTS = 40;
/** Some scripts, such as Ol Chiki, need many tokens; longer batches would not fit in one answer. */
const MAX_CHARACTERS = 1500;

/** The next texts to translate together. Always at least one. */
export function nextBatch(texts: readonly string[]): string[] {
  let characters = 0;
  const end = texts.findIndex((text, i) => {
    characters += text.length;
    return i > 0 && (i >= MAX_TEXTS || characters > MAX_CHARACTERS);
  });
  return texts.slice(0, end === -1 ? texts.length : end);
}
