import { UnauthorizedException } from '@nestjs/common';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { TokenService } from './token.service.js';

let tokens: TokenService;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  tokens = new TokenService({
    privateKey: await exportPKCS8(privateKey),
    publicKey: await exportSPKI(publicKey),
  });
});

describe('TokenService', () => {
  it('round-trips the subject and role', async () => {
    const token = await tokens.sign({ id: 'user-1', role: 'admin' });

    await expect(tokens.verify(token)).resolves.toEqual({ id: 'user-1', role: 'admin' });
  });

  it('rejects a garbage token', async () => {
    await expect(tokens.verify('not-a-token')).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a token signed with a different key', async () => {
    const other = await generateKeyPair('ES256', { extractable: true });
    const foreign = new TokenService({
      privateKey: await exportPKCS8(other.privateKey),
      publicKey: await exportSPKI(other.publicKey),
    });
    const token = await foreign.sign({ id: 'user-2', role: 'player' });

    await expect(tokens.verify(token)).rejects.toThrow(UnauthorizedException);
  });
});
