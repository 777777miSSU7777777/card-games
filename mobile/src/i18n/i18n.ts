import { en } from './locales/en';
import { type MessageKey, ru } from './locales/ru';

export type { MessageKey } from './locales/ru';

/** UI languages supported by the app. */
export type Locale = 'ru' | 'en';

/**
 * The app has no dependency that reliably reports the device locale, so Russian is the
 * deliberate default. The choice lives in `App` state only and is not persisted.
 */
export const DEFAULT_LOCALE: Locale = 'ru';

/** Languages in display order for the RU/EN switch. */
export const LOCALES: readonly Locale[] = ['ru', 'en'];

/** Fixed self-labels of the language switch; intentionally identical in both locales. */
export const LOCALE_LABELS: Record<Locale, string> = {
  ru: 'RU',
  en: 'EN',
};

const DICTIONARIES: Record<Locale, Record<MessageKey, string>> = { ru, en };

/** Values substituted into `{{name}}` placeholders of a message. */
export type TranslationParams = Readonly<Record<string, string | number>>;

/**
 * Renders a message in the given locale, substituting `{{key}}` placeholders from `params`.
 *
 * Unknown placeholders are left untouched; all keys are checked at compile time.
 */
export function translate(locale: Locale, key: MessageKey, params?: TranslationParams): string {
  const template = DICTIONARIES[locale][key];
  if (!params) {
    return template;
  }

  return template.replace(/\{\{(\w+)\}\}/g, (placeholder, name: string) => {
    const value = params[name];
    return value === undefined ? placeholder : String(value);
  });
}
