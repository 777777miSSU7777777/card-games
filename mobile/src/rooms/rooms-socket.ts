import type { RoomMember } from '../api/rooms-api';
import {
  buildRoomsWebSocketUrl,
  parseServerEvent,
  type RoomSocketErrorCode,
  type ServerEvent,
} from '../api/rooms-socket-api';

/** Lifecycle of the realtime room connection rendered by the room UI. */
export type RoomsConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/** Error delivered to the UI; `code` is localized and `message` is never shown verbatim. */
export interface RoomsSocketError {
  readonly code: RoomSocketErrorCode;
  readonly message: string;
}

/** Callbacks through which the room socket publishes frames and its own lifecycle. */
export interface RoomsSocketCallbacks {
  readonly onStatus: (status: RoomsConnectionStatus) => void;
  readonly onMembers: (roomId: string, members: readonly RoomMember[]) => void;
  readonly onPresence: (roomId: string, onlineUserIds: readonly string[]) => void;
  readonly onError: (error: RoomsSocketError) => void;
}

const RECONNECT_BASE_DELAY_MS = 1000;
const RECONNECT_MAX_DELAY_MS = 30000;
const RECONNECT_MAX_EXPONENT = 5;
const AUTH_TIMEOUT_MS = 10000;
const NORMAL_CLOSE_CODE = 1000;
const AUTH_FAILED_CLOSE_CODE = 4401;

/**
 * One authenticated WebSocket connection to a room's membership and presence channel.
 *
 * The socket opens the transport, sends the `auth` frame as soon as the connection is ready
 * and reports `open` only after the server confirms authentication with `auth_ok`. A dropped
 * connection or a missing `auth_ok` within the server's 10-second window is retried with
 * capped exponential backoff until `disconnect()` is called. Authentication failures and
 * revoked access (`4401`) are terminal, because retrying with the same token would loop
 * forever.
 *
 * The session token is passed by the caller for each socket instance and only lives in the
 * `auth` frame; it is never appended to the URL, written to app state, or logged.
 */
export class RoomsSocket {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private authTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private status: RoomsConnectionStatus = 'idle';
  private stopped = true;
  private receivedError = false;
  /** Incremented for every socket so that events of an abandoned socket are ignored. */
  private generation = 0;

  constructor(
    private readonly roomId: string,
    private readonly token: string,
    private readonly callbacks: RoomsSocketCallbacks,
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
    this.closeSocket('client closed');
    this.setStatus('closed');
  }

  private open(status: 'connecting' | 'reconnecting'): void {
    this.clearReconnectTimer();
    this.clearAuthTimer();

    this.setStatus(status);
    this.receivedError = false;
    const generation = ++this.generation;

    let socket: WebSocket;
    try {
      socket = new WebSocket(buildRoomsWebSocketUrl());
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

    this.handleFrame(frame);
  }

  private handleFrame(frame: ServerEvent): void {
    switch (frame.type) {
      case 'auth_ok':
        this.clearAuthTimer();
        this.reconnectAttempt = 0;
        this.setStatus('open');
        break;
      case 'members':
        this.callbacks.onMembers(frame.data.roomId, frame.data.members);
        break;
      case 'presence':
        this.callbacks.onPresence(frame.data.roomId, frame.data.onlineUserIds);
        break;
      case 'error':
        this.receivedError = true;
        this.callbacks.onError({ code: frame.data.code, message: frame.data.message });
        break;
    }
  }

  private sendAuth(socket: WebSocket): void {
    try {
      socket.send(
        JSON.stringify({
          event: 'auth',
          data: { token: this.token, roomId: this.roomId },
        }),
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

    if (this.stopped) {
      this.setStatus('closed');
      return;
    }

    if (code === AUTH_FAILED_CLOSE_CODE) {
      this.stopped = true;
      this.clearReconnectTimer();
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

  private setStatus(status: RoomsConnectionStatus): void {
    if (this.status === status) {
      return;
    }

    this.status = status;
    this.callbacks.onStatus(status);
  }
}
