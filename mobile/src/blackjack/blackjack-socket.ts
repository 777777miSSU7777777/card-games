import {
  buildBlackjackWebSocketUrl,
  type ClientEvent,
  type ErrorCode,
  type GameView,
  parseServerEvent,
} from '../api/blackjack-api';

/** Lifecycle of the realtime blackjack connection rendered by the table. */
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
  /** Called once for a terminal `4401`; the table must close instead of reconnecting. */
  readonly onTerminal: (error: BlackjackSocketError) => void;
}

const RECONNECT_BASE_DELAY_MS = 1000;
const RECONNECT_MAX_DELAY_MS = 30000;
const RECONNECT_MAX_EXPONENT = 5;
const AUTH_TIMEOUT_MS = 10000;
const NORMAL_CLOSE_CODE = 1000;
const AUTH_FAILED_CLOSE_CODE = 4401;

const TERMINAL_ERROR_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'ERR_UNAUTHORIZED',
  'ERR_ROOM_NOT_FOUND',
  'ERR_BLACKJACK_NOT_BLACKJACK',
]);

/**
 * One authenticated WebSocket connection to a room's blackjack table.
 *
 * The socket sends the `auth` frame as soon as the transport is ready and reports `open`
 * only after the server confirms authentication with `auth_ok`. Dropped connections are
 * retried with capped exponential backoff until `disconnect()` is called. A `4401` close is
 * terminal and is reported through `onTerminal`, so the table can leave instead of looping.
 *
 * The session token is passed by the caller and only lives in the `auth` frame; it is never
 * appended to the URL, stored in component state, or logged. Game state stays with the table:
 * the socket only transports `GameView` snapshots and client intents.
 */
export class BlackjackSocket {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private authTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private status: BlackjackConnectionStatus = 'idle';
  private stopped = true;
  private authenticated = false;
  private lastFatalError: BlackjackSocketError | null = null;
  /** Incremented for every socket so that events of an abandoned socket are ignored. */
  private generation = 0;

  constructor(
    private readonly roomId: string,
    private readonly token: string,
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
    this.clearAuthTimer();
    this.authenticated = false;
    this.lastFatalError = null;
    this.closeSocket('client closed');
    this.setStatus('closed');
  }

  /**
   * Sends one client frame.
   *
   * Returns `false` when the socket is not authenticated yet, so a click that raced with a
   * reconnect is ignored instead of throwing or mutating local game state.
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
    this.clearAuthTimer();

    this.setStatus(status);
    this.authenticated = false;
    this.lastFatalError = null;
    const generation = ++this.generation;

    let socket: WebSocket;
    try {
      socket = new WebSocket(buildBlackjackWebSocketUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket = socket;
    this.authTimer = setTimeout(() => {
      if (generation === this.generation) {
        this.handleAuthTimeout();
      }
    }, AUTH_TIMEOUT_MS);

    socket.onopen = () => {
      if (generation !== this.generation) {
        return;
      }

      this.sendAuth(socket);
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
        this.clearAuthTimer();
        this.authenticated = true;
        this.reconnectAttempt = 0;
        this.setStatus('open');
        break;
      case 'state':
        this.callbacks.onState(frame.data);
        break;
      case 'error':
        this.handleServerError({ code: frame.data.code, message: frame.data.message });
        break;
    }
  }

  private handleServerError(error: BlackjackSocketError): void {
    if (TERMINAL_ERROR_CODES.has(error.code)) {
      this.lastFatalError = error;
    }
    this.callbacks.onError(error);
  }

  private sendAuth(socket: WebSocket): void {
    try {
      socket.send(
        JSON.stringify({
          event: 'auth',
          data: { token: this.token, roomId: this.roomId },
        } satisfies ClientEvent),
      );
    } catch {
      // A failed send is followed by `close`, which schedules the reconnect.
    }
  }

  private handleAuthTimeout(): void {
    this.authTimer = null;
    // The server would reject a late auth with 4401; reconnecting is the only recovery.
    this.generation += 1;
    this.closeSocket('auth timeout');
    this.scheduleReconnect();
  }

  private handleClose(code: number): void {
    this.clearAuthTimer();
    this.authenticated = false;

    if (this.stopped) {
      this.setStatus('closed');
      return;
    }

    if (code === AUTH_FAILED_CLOSE_CODE) {
      this.stopped = true;
      this.clearReconnectTimer();
      const terminal = this.lastFatalError ?? {
        code: 'ERR_UNAUTHORIZED',
        message: 'Authentication failed',
      };
      if (this.lastFatalError === null) {
        this.callbacks.onError(terminal);
      }
      this.callbacks.onTerminal(terminal);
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
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped) {
        return;
      }

      this.open('reconnecting');
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearAuthTimer(): void {
    if (this.authTimer !== null) {
      clearTimeout(this.authTimer);
      this.authTimer = null;
    }
  }

  private closeSocket(reason: string): void {
    const socket = this.socket;
    this.socket = null;
    if (socket === null) {
      return;
    }

    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close(NORMAL_CLOSE_CODE, reason);
      }
    } catch {
      // The socket is already gone; there is nothing left to clean up.
    }
  }

  private setStatus(status: BlackjackConnectionStatus): void {
    if (this.status === status) {
      return;
    }

    this.status = status;
    this.callbacks.onStatus(status);
  }
}
