import assert from 'node:assert/strict';
import test from 'node:test';
import { type RoomEvent, RoomEventsService } from './room-events.service.js';

test('RoomEventsService delivers events to every current subscriber', () => {
  const service = new RoomEventsService();
  const first: RoomEvent[] = [];
  const second: RoomEvent[] = [];
  service.subscribe((event) => first.push(event));
  service.subscribe((event) => second.push(event));

  const event: RoomEvent = {
    type: 'member_removed',
    roomId: 'room-1',
    userId: 'user-1',
  };
  service.emit(event);

  assert.deepEqual(first, [event]);
  assert.deepEqual(second, [event]);
});

test('unsubscribe stops delivery and is idempotent', () => {
  const service = new RoomEventsService();
  const events: RoomEvent[] = [];
  const unsubscribe = service.subscribe((event) => events.push(event));

  unsubscribe();
  unsubscribe();
  service.emit({ type: 'room_deleted', roomId: 'room-1' });

  assert.deepEqual(events, []);
});

test('a subscriber added during delivery receives the next event', () => {
  const service = new RoomEventsService();
  const events: string[] = [];
  service.subscribe((event) => {
    events.push(`first:${event.type}`);
    service.subscribe((next) => events.push(`second:${next.type}`));
  });

  service.emit({ type: 'room_deleted', roomId: 'room-1' });
  service.emit({ type: 'room_deleted', roomId: 'room-2' });

  assert.deepEqual(events, ['first:room_deleted', 'first:room_deleted', 'second:room_deleted']);
});
