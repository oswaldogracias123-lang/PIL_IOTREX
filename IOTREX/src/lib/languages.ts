// One list for the web app and the API.
export * from '../../server/src/lib/languages';

/** For dates with names of days or months. English follows the settings of the device. */
export const dateLocale = (language: string): string | undefined => (language === 'en' ? undefined : `${language}-IN`);
