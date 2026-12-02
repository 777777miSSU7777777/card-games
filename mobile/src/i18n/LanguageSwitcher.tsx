import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LOCALE_LABELS, LOCALES, type Locale } from './i18n';

export interface LanguageSwitcherProps {
  readonly locale: Locale;
  readonly onChange: (locale: Locale) => void;
}

/** Two-state RU/EN switch shared by the entry and home screens. */
export function LanguageSwitcher({ locale, onChange }: LanguageSwitcherProps) {
  return (
    <View style={styles.container}>
      {LOCALES.map((item) => {
        const isActive = item === locale;
        return (
          <Pressable
            key={item}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
            onPress={() => onChange(item)}
            style={[styles.option, isActive && styles.optionActive]}
          >
            <Text style={[styles.label, isActive && styles.labelActive]}>
              {LOCALE_LABELS[item]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: '#d0d0d7',
    borderRadius: 8,
    overflow: 'hidden',
  },
  option: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#fff',
  },
  optionActive: {
    backgroundColor: '#2563eb',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#444',
  },
  labelActive: {
    color: '#fff',
  },
});
