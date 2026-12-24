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
  /** Only the larger, slower Gemini speech model speaks this language. */
  needsLargeVoice?: true;
  /** Not on Gemini's list of speech languages: it does speak, but the accent can be off. */
  approximateVoice?: true;
}

export const LANGUAGES = {
  en: { name: 'English', native: 'English', locale: 'en-IN', script: 'Latin', browserListens: true },
  hi: { name: 'Hindi', native: 'हिन्दी', locale: 'hi-IN', script: 'Devanagari', browserListens: true },
  mr: { name: 'Marathi', native: 'मराठी', locale: 'mr-IN', script: 'Devanagari', browserListens: true, standIn: 'hi' },
  as: { name: 'Assamese', native: 'অসমীয়া', locale: 'as-IN', script: 'Bengali-Assamese', standIn: 'bn' },
  awa: { name: 'Awadhi', native: 'अवधी', locale: 'awa-IN', script: 'Devanagari', standIn: 'hi' },
  bn: { name: 'Bengali', native: 'বাংলা', locale: 'bn-IN', script: 'Bengali', browserListens: true },
  bho: { name: 'Bhojpuri', native: 'भोजपुरी', locale: 'bho-IN', script: 'Devanagari', standIn: 'hi' },
  brx: { name: 'Bodo', native: 'बर’', locale: 'brx-IN', script: 'Devanagari', standIn: 'hi', approximateVoice: true },
  hne: { name: 'Chhattisgarhi', native: 'छत्तीसगढ़ी', locale: 'hne-IN', script: 'Devanagari', standIn: 'hi' },
  doi: { name: 'Dogri', native: 'डोगरी', locale: 'doi-IN', script: 'Devanagari', standIn: 'hi', approximateVoice: true },
  gu: { name: 'Gujarati', native: 'ગુજરાતી', locale: 'gu-IN', script: 'Gujarati', browserListens: true },
  bgc: { name: 'Haryanvi', native: 'हरियाणवी', locale: 'bgc-IN', script: 'Devanagari', standIn: 'hi', approximateVoice: true },
  kn: { name: 'Kannada', native: 'ಕನ್ನಡ', locale: 'kn-IN', script: 'Kannada', browserListens: true },
  ks: { name: 'Kashmiri', native: 'کٲشُر', locale: 'ks-IN', script: 'Perso-Arabic' },
  kok: { name: 'Konkani', native: 'कोंकणी', locale: 'kok-IN', script: 'Devanagari', standIn: 'hi', approximateVoice: true },
  mag: { name: 'Magahi', native: 'मगही', locale: 'mag-IN', script: 'Devanagari', standIn: 'hi' },
  mai: { name: 'Maithili', native: 'मैथिली', locale: 'mai-IN', script: 'Devanagari', standIn: 'hi' },
  ml: { name: 'Malayalam', native: 'മലയാളം', locale: 'ml-IN', script: 'Malayalam', browserListens: true },
  mni: { name: 'Manipuri (Meitei)', native: 'ꯃꯤꯇꯩꯂꯣꯟ', locale: 'mni-Mtei-IN', script: 'Meetei Mayek' },
  lus: { name: 'Mizo', native: 'Mizo ṭawng', locale: 'lus-IN', script: 'Latin' },
  ne: { name: 'Nepali', native: 'नेपाली', locale: 'ne-NP', script: 'Devanagari', browserListens: true, standIn: 'hi' },
  or: { name: 'Odia', native: 'ଓଡ଼ିଆ', locale: 'or-IN', script: 'Odia' },
  pa: { name: 'Punjabi', native: 'ਪੰਜਾਬੀ', locale: 'pa-Guru-IN', script: 'Gurmukhi', browserListens: true },
  raj: { name: 'Rajasthani', native: 'राजस्थानी', locale: 'raj-IN', script: 'Devanagari', standIn: 'hi', approximateVoice: true },
  sa: { name: 'Sanskrit', native: 'संस्कृतम्', locale: 'sa-IN', script: 'Devanagari', standIn: 'hi', approximateVoice: true },
  sat: { name: 'Santali', native: 'ᱥᱟᱱᱛᱟᱲᱤ', locale: 'sat-IN', script: 'Ol Chiki' },
  sd: { name: 'Sindhi', native: 'سنڌي', locale: 'sd-IN', script: 'Perso-Arabic', needsLargeVoice: true },
  ta: { name: 'Tamil', native: 'தமிழ்', locale: 'ta-IN', script: 'Tamil', browserListens: true },
  te: { name: 'Telugu', native: 'తెలుగు', locale: 'te-IN', script: 'Telugu', browserListens: true },
  tcy: { name: 'Tulu', native: 'ತುಳು', locale: 'tcy-IN', script: 'Kannada', standIn: 'kn', approximateVoice: true },
  ur: { name: 'Urdu', native: 'اردو', locale: 'ur-IN', script: 'Perso-Arabic', browserListens: true, approximateVoice: true },
} as const satisfies Record<string, LanguageInfo>;

export type LangCode = keyof typeof LANGUAGES;
export const LANG_CODES = Object.keys(LANGUAGES) as [LangCode, ...LangCode[]];
export const languageInfo = (code: LangCode): LanguageInfo => LANGUAGES[code];
export const isLangCode = (value: unknown): value is LangCode => typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
/** "தமிழ் (Tamil)", for menus. */
export const languageLabel = (code: LangCode): string =>
  code === 'en' ? 'English' : `${LANGUAGES[code].native} (${LANGUAGES[code].name})`;
/**
 * "Tulu (ತುಳು), in the Kannada script". Without its own name a small language comes back as the big
 * one next to it (Tulu as Kannada), and without the script some answers come in Latin letters.
 */
export const languageForAi = (code: LangCode): string => `${LANGUAGES[code].name} (${LANGUAGES[code].native}), in the ${LANGUAGES[code].script} script`;

const UNICODE_SCRIPTS: Record<string, string> = {
  Latin: 'Latin', Devanagari: 'Devanagari', Bengali: 'Bengali', 'Bengali-Assamese': 'Bengali', Gujarati: 'Gujarati', Kannada: 'Kannada',
  'Perso-Arabic': 'Arabic', Malayalam: 'Malayalam', 'Meetei Mayek': 'Meetei_Mayek', Odia: 'Oriya', Gurmukhi: 'Gurmukhi', 'Ol Chiki': 'Ol_Chiki', Tamil: 'Tamil', Telugu: 'Telugu',
};
const onlyIn = (scripts: string[]) =>
  new RegExp(`^(?:\\P{L}|${[...new Set(scripts.map((s) => UNICODE_SCRIPTS[s]))].map((s) => `\\p{Script=${s}}`).join('|')}|\\p{Script=Common}|\\p{Script=Inherited})*$`, 'u');

/** True when the text uses only the script of this language, besides Latin words such as "AI" or "pH". */
export const isInScriptOf = (text: string, code: LangCode): boolean => onlyIn([LANGUAGES[code].script, 'Latin']).test(text);
/** True when every letter belongs to a script of one of our languages. */
export const isInKnownScripts = (text: string): boolean => onlyIn(LANG_CODES.map((code) => LANGUAGES[code].script)).test(text);
