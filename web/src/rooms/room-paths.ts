/** Route patterns shared by the app switch and the components that navigate. */
export const HOME_ROUTE_PATH = '/';
export const ROOM_ROUTE_PATH = '/rooms/:roomId';
export const JOIN_ROUTE_PATH = '/join/:inviteCode';

/** Builds the address of an opened room. */
export function roomPath(roomId: string): string {
  return `/rooms/${encodeURIComponent(roomId)}`;
}

/** Builds the address of an invite link that joins the room automatically. */
export function joinPath(inviteCode: string): string {
  return `/join/${encodeURIComponent(inviteCode)}`;
}
