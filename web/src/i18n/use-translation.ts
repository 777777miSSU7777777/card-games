import { useCallback, useMemo } from 'react';
import { useAppDispatch, useAppSelector } from '../store.js';
import {
  type Locale,
  type MessageKey,
  setLocale as persistLocale,
  type TranslationParams,
  translate,
} from './i18n.js';
import { setLocale as setLocaleAction } from './i18n-slice.js';

/** Interface returned by `useTranslation`: a typed translator plus the active locale. */
export interface Translation {
  readonly t: (key: MessageKey, params?: TranslationParams) => string;
  readonly locale: Locale;
  readonly setLocale: (locale: Locale) => void;
}

/**
 * Reads the locale from the store, exposes a typed `t`, and persists explicit language
 * changes to `cg.locale` so the choice survives reloads.
 */
export function useTranslation(): Translation {
  const locale = useAppSelector((state) => state.i18n.locale);
  const dispatch = useAppDispatch();

  const setLocale = useCallback(
    (nextLocale: Locale) => {
      persistLocale(nextLocale);
      dispatch(setLocaleAction(nextLocale));
    },
    [dispatch],
  );

  const t = useCallback(
    (key: MessageKey, params?: TranslationParams) => translate(locale, key, params),
    [locale],
  );

  return useMemo(() => ({ t, locale, setLocale }), [t, locale, setLocale]);
}
