import { SegmentedControl } from '@mantine/core';
import { isLocale, type Locale } from './i18n.js';
import { useTranslation } from './use-translation.js';

interface LanguageOption {
  readonly value: Locale;
  readonly label: string;
}

/** Language names stay in their own language, so they are intentionally not translated. */
const LANGUAGE_OPTIONS: LanguageOption[] = [
  { value: 'ru', label: 'RU' },
  { value: 'en', label: 'EN' },
];

/** RU/EN switch shown on every screen; the choice is persisted by `useTranslation`. */
export function LanguageSwitcher() {
  const { locale, setLocale, t } = useTranslation();

  return (
    <SegmentedControl
      aria-label={t('language.label')}
      data={LANGUAGE_OPTIONS}
      value={locale}
      onChange={(value) => {
        if (isLocale(value)) {
          setLocale(value);
        }
      }}
      size="xs"
    />
  );
}
