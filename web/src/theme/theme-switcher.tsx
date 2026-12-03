import { type MantineColorScheme, SegmentedControl, useMantineColorScheme } from '@mantine/core';
import type { MessageKey } from '../i18n/i18n.js';
import { useTranslation } from '../i18n/use-translation.js';

interface ThemeOption {
  readonly value: MantineColorScheme;
  readonly labelKey: MessageKey;
}

const THEME_OPTIONS: ThemeOption[] = [
  { value: 'auto', labelKey: 'theme.auto' },
  { value: 'light', labelKey: 'theme.light' },
  { value: 'dark', labelKey: 'theme.dark' },
];

/** Light/Dark/System switch; Mantine persists the choice in localStorage. */
export function ThemeSwitcher() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const { t } = useTranslation();

  return (
    <SegmentedControl
      aria-label={t('theme.label')}
      data={THEME_OPTIONS.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
      value={colorScheme}
      onChange={(value) => {
        if (value === 'auto' || value === 'light' || value === 'dark') {
          setColorScheme(value);
        }
      }}
      size="xs"
    />
  );
}
