const INVITE_CODE_GROUP_SIZE = 4;
const INVITE_CODE_SEPARATOR = '-';

/**
 * Formats an invite code as `XXXX-XXXX` for display.
 *
 * Accepts both canonical (`ABCD2345`) and already formatted (`ABCD-2345`) codes: everything
 * except letters and digits is dropped and the rest is split into groups of four.
 */
export function formatInviteCode(code: string): string {
  const normalized = code.toUpperCase().replace(/[^0-9A-Z]/g, '');
  const groups: string[] = [];
  for (let offset = 0; offset < normalized.length; offset += INVITE_CODE_GROUP_SIZE) {
    groups.push(normalized.slice(offset, offset + INVITE_CODE_GROUP_SIZE));
  }

  return groups.join(INVITE_CODE_SEPARATOR);
}
