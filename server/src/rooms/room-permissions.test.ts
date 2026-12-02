import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteDenial, kickDenial, leaveDenial } from './room-permissions.js';

test('an invited member may leave the room', () => {
  assert.equal(leaveDenial('invited'), null);
});

test('the owner cannot leave the room', () => {
  assert.equal(leaveDenial('owner'), 'ERR_OWNER_CANNOT_LEAVE');
});

test('the owner may delete the room', () => {
  assert.equal(deleteDenial('owner'), null);
});

test('an invited member cannot delete the room', () => {
  assert.equal(deleteDenial('invited'), 'ERR_ROOM_FORBIDDEN');
});

test('the owner may kick an invited member', () => {
  assert.equal(kickDenial('owner', 'invited'), null);
});

test('an invited member cannot kick anyone, even a missing user', () => {
  assert.equal(kickDenial('invited', 'invited'), 'ERR_ROOM_FORBIDDEN');
  assert.equal(kickDenial('invited', null), 'ERR_ROOM_FORBIDDEN');
});

test('the owner cannot kick themself or any other owner', () => {
  assert.equal(kickDenial('owner', 'owner'), 'ERR_CANNOT_KICK_OWNER');
});

test('the owner gets a missing-member error for a user outside the room', () => {
  assert.equal(kickDenial('owner', null), 'ERR_MEMBER_NOT_FOUND');
});
