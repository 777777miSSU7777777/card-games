import { Injectable } from '@nestjs/common';

/** Events emitted after a room membership or room lifecycle change has been persisted. */
export type RoomEvent =
  | {
      readonly type: 'member_joined';
      readonly roomId: string;
      readonly userId: string;
    }
  | {
      readonly type: 'member_removed';
      readonly roomId: string;
      readonly userId: string;
    }
  | {
      readonly type: 'room_deleted';
      readonly roomId: string;
    };

export type RoomEventSubscriber = (event: RoomEvent) => void;

/**
 * Tiny in-process room event bus. It has no persistence and no cross-process delivery; it
 * exists so game gateways can revoke live sockets without importing the blackjack module.
 */
@Injectable()
export class RoomEventsService {
  private readonly subscribers = new Set<RoomEventSubscriber>();

  /** Subscribes a listener and returns an idempotent unsubscribe function. */
  subscribe(subscriber: RoomEventSubscriber): () => void {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  }

  /** Delivers an event to a snapshot of the current subscribers. */
  emit(event: RoomEvent): void {
    for (const subscriber of [...this.subscribers]) {
      subscriber(event);
    }
  }
}
