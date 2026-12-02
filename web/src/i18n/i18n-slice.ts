import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { detectLocale, type Locale } from './i18n.js';

export interface I18nState {
  readonly locale: Locale;
}

const initialState: I18nState = {
  locale: detectLocale(),
};

/**
 * Keeps the active locale. The reducer is pure; the language preference is persisted by
 * `useTranslation`, which is the only caller of the `setLocale` action.
 */
export const i18nSlice = createSlice({
  name: 'i18n',
  initialState,
  reducers: {
    setLocale(state, action: PayloadAction<Locale>) {
      state.locale = action.payload;
    },
  },
});

export const { setLocale } = i18nSlice.actions;
export const i18nReducer = i18nSlice.reducer;
