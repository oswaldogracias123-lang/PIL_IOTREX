/**
 * Every language the app speaks. The web app imports this file too, so there is one list.
 * It must not import anything that only runs on the server.
 */
export interface LanguageInfo {
  /** English name, used in instructions to the AI. */
  name: string;
  /** Name in its own script, shown in the language menus. */
  native: string;
  /** Tag for browser voices, speech recognition and <html lang>. */
  locale: string;
  script: string;
  /** Browsers have speech recognition for this language. Otherwise the sentence is recorded and sent to Gemini. */
  browserListens?: true;
  /** Language whose device voice can read this script when the cloud voice cannot be reached. */
  standIn?: string;
}

export const LANGUAGES = {
  en: { name: 'English', native: 'English', locale: 'en-IN', script: 'Latin', browserListens: true },
  hi: { name: 'Hindi', native: 'हिन्दी', locale: 'hi-IN', script: 'Devanagari', browserListens: true },
  mr: { name: 'Marathi', native: 'मराठी', locale: 'mr-IN', script: 'Devanagari', browserListens: true, standIn: 'hi' },
} as const satisfies Record<string, LanguageInfo>;

export type LangCode = keyof typeof LANGUAGES;
export const LANG_CODES = Object.keys(LANGUAGES) as [LangCode, ...LangCode[]];
export const languageInfo = (code: LangCode): LanguageInfo => LANGUAGES[code];
export const isLangCode = (value: unknown): value is LangCode => typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
/** "मराठी (Marathi)", for menus. */
export const languageLabel = (code: LangCode): string =>
  code === 'en' ? 'English' : `${LANGUAGES[code].native} (${LANGUAGES[code].name})`;
/**
 * "Marathi (मराठी), in the Devanagari script". Without the script some answers come in Latin letters.
 */
export const languageForAi = (code: LangCode): string => `${LANGUAGES[code].name} (${LANGUAGES[code].native}), in the ${LANGUAGES[code].script} script`;

/** True when every letter belongs to a script of one of our languages. */
export const isInKnownScripts = (text: string): boolean => /^(?:\P{L}|\p{Script=Latin}|\p{Script=Devanagari}|\p{Script=Common}|\p{Script=Inherited})*$/u.test(text);
