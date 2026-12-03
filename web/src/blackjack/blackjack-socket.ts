import {
  buildBlackjackWebSocketUrl,
  type ClientEvent,
  type ErrorCode,
  type GameView,
  parseServerEvent,
} from '../api/blackjack-api.js';
import { getSessionToken } from '../auth/session-storage.js';

/** Lifecycle of the realtime connection rendered by the blackjack UI. */
export type BlackjackConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/** Error delivered to the UI; `code` is localized and `message` is never shown verbatim. */
export interface BlackjackSocketError {
  readonly code: ErrorCode;
  readonly message: string;
}

/** Callbacks through which the socket publishes frames and its own lifecycle. */
export interface BlackjackSocketCallbacks {
  readonly onStatus: (status: BlackjackConnectionStatus) => void;
  readonly onState: (game: GameView) => void;
  readonly onError: (error: BlackjackSocketError) => void;
}

const RECONNECT_BASE_DELAY_MS = 1000;
const RECONNECT_MAX_DELAY_MS = 30000;
const RECONNECT_MAX_EXPONENT = 5;
const NORMAL_CLOSE_CODE = 1000;
const AUTH_FAILED_CLOSE_CODE = 4401;

/**
 * One authenticated WebSocket connection to a blackjack room.
 *
 * The socket opens the connection, sends the `auth` frame as soon as the transport is ready
 * and reports `open` only after the server confirms authentication with `auth_ok`. A dropped
 * connection is retried with capped exponential backoff for as long as the owner keeps the
 * socket connected: `disconnect()` stops every timer and future attempt. Authentication
 * failures (`4401`) are terminal, because retrying with the same token would loop forever.
 *
 * The session token is read from `getSessionToken()` for each attempt and only lives in the
 * `auth` frame; it is never stored in Redux or written to the console. Client frames are built
 * by the UI and sent through `send()`, so the socket keeps no game state of its own: neither
 * the session token nor the selected dealer-player is duplicated here.
 */
export class BlackjackSocket {
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private status: BlackjackConnectionStatus = 'idle';
  private stopped = true;
  private authenticated = false;
  private receivedError = false;
  /** Incremented for every socket so that events of an abandoned socket are ignored. */
  private generation = 0;

  constructor(
    private readonly roomId: string,
    private readonly callbacks: BlackjackSocketCallbacks,
  ) {}

  /** Starts the first connection attempt; repeated calls while active are ignored. */
  connect(): void {
    if (!this.stopped) {
      return;
    }

    this.stopped = false;
    this.reconnectAttempt = 0;
    this.open('connecting');
  }

  /** Closes the connection and stops reconnecting; safe to call more than once. */
  disconnect(): void {
    this.stopped = true;
    this.generation += 1;
    this.clearReconnectTimer();
    this.authenticated = false;

    const socket = this.socket;
    this.socket = null;
    if (socket !== null) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
          socket.close(NORMAL_CLOSE_CODE, 'client closed');
        }
      } catch {
        // The socket is already gone; there is nothing left to clean up.
      }
    }

    this.setStatus('closed');
  }

  /**
   * Sends one client frame.
   *
   * Returns `false` when the socket is not authenticated yet, so UI handlers can ignore a
   * click that raced with a reconnect instead of throwing.
   */
  send(event: ClientEvent): boolean {
    const socket = this.socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN || !this.authenticated) {
      return false;
    }

    try {
      socket.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }

  private open(status: 'connecting' | 'reconnecting'): void {
    this.clearReconnectTimer();

    const token = getSessionToken();
    if (token === null) {
      this.fail({ code: 'ERR_UNAUTHORIZED', message: 'No session token available' });
      return;
    }

    this.setStatus(status);
    this.receivedError = false;
    const generation = ++this.generation;

    let socket: WebSocket;
    try {
      socket = new WebSocket(buildBlackjackWebSocketUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket = socket;
    socket.onopen = () => {
      if (generation !== this.generation) {
        return;
      }

      this.sendAuth(socket, token);
    };
    socket.onmessage = (event) => {
      if (generation !== this.generation) {
        return;
      }

      this.handleMessage(event.data);
    };
    socket.onclose = (event) => {
      if (generation !== this.generation) {
        return;
      }

      this.socket = null;
      this.handleClose(event.code);
    };
  }

  private handleMessage(data: unknown): void {
    if (typeof data !== 'string') {
      return;
    }

    const frame = parseServerEvent(data);
    if (frame === null) {
      return;
    }

    switch (frame.type) {
      case 'auth_ok':
        this.authenticated = true;
        this.reconnectAttempt = 0;
        this.setStatus('open');
        break;
      case 'state':
        this.callbacks.onState(frame.data);
        break;
      case 'error':
        this.receivedError = true;
        this.callbacks.onError({ code: frame.data.code, message: frame.data.message });
        break;
      default:
        break;
    }
  }

  private sendAuth(socket: WebSocket, token: string): void {
    try {
      socket.send(
        JSON.stringify({
          event: 'auth',
          data: { token, roomId: this.roomId },
        } satisfies ClientEvent),
      );
    } catch {
      // A failed send is followed by `close`, which schedules the reconnect.
    }
  }

  private handleClose(code: number): void {
    this.authenticated = false;

    if (this.stopped) {
      this.setStatus('closed');
      return;
    }

    if (code === AUTH_FAILED_CLOSE_CODE) {
      this.stopped = true;
      if (!this.receivedError) {
        this.callbacks.onError({
          code: 'ERR_UNAUTHORIZED',
          message: 'Authentication failed or timed out',
        });
      }
      this.setStatus('closed');
      return;
    }

    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer !== null) {
      return;
    }

    this.reconnectAttempt += 1;
    const exponent = Math.min(this.reconnectAttempt - 1, RECONNECT_MAX_EXPONENT);
    const delay = Math.min(RECONNECT_BASE_DELAY_MS * 2 ** exponent, RECONNECT_MAX_DELAY_MS);
    this.setStatus('reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped) {
        return;
      }

      this.open('reconnecting');
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private fail(error: BlackjackSocketError): void {
    this.stopped = true;
    this.callbacks.onError(error);
    this.setStatus('closed');
  }

  private setStatus(status: BlackjackConnectionStatus): void {
    if (this.status === status) {
      return;
    }

    this.status = status;
    this.callbacks.onStatus(status);
  }
}
