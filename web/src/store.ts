import { configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import { authReducer } from './auth/auth-slice.js';
import { blackjackReducer } from './blackjack/blackjack-slice.js';
import { i18nReducer } from './i18n/i18n-slice.js';
import { roomsReducer } from './rooms/rooms-slice.js';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    blackjack: blackjackReducer,
    i18n: i18nReducer,
    rooms: roomsReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

/** Typed Redux hooks used by every component in the application. */
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
