import { Group } from '@mantine/core';
import { LanguageSwitcher } from '../i18n/language-switcher.js';
import { ThemeSwitcher } from './theme-switcher.js';

/** Language and theme switches shown together in every screen header. */
export function UiControls() {
  return (
    <Group gap="xs" align="center" wrap="wrap">
      <LanguageSwitcher />
      <ThemeSwitcher />
    </Group>
  );
}
