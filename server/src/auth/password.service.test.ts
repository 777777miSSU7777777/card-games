import { describe, expect, it } from 'vitest';
import { PasswordService } from './password.service.js';

const passwords = new PasswordService();

describe('PasswordService', () => {
  it('verifies a password against its hash', async () => {
    const passwordHash = await passwords.hash('correct horse battery');

    expect(await passwords.verify(passwordHash, 'correct horse battery')).toBe(true);
    expect(await passwords.verify(passwordHash, 'wrong password')).toBe(false);
  });

  it('produces a different hash for the same password', async () => {
    const [first, second] = await Promise.all([
      passwords.hash('same-password-1'),
      passwords.hash('same-password-1'),
    ]);

    expect(first).not.toBe(second);
  });

  it('returns false for a malformed hash', async () => {
    expect(await passwords.verify('not-a-hash', 'whatever')).toBe(false);
  });
});
