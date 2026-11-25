import { readFileSync } from 'node:fs';
import { importPKCS8, importSPKI } from 'jose';
import type { AppConfig } from '../infra/config/app-config.js';

export const JWT_KEYS = Symbol('JWT_KEYS');

export interface JwtKeys {
  readonly privateKey: string;
  readonly publicKey: string;
}

export async function loadJwtKeys(config: AppConfig): Promise<JwtKeys> {
  const keys: JwtKeys = {
    privateKey: readFileSync(config.jwtPrivateKeyPath, 'utf8'),
    publicKey: readFileSync(config.jwtPublicKeyPath, 'utf8'),
  };

  try {
    await importPKCS8(keys.privateKey, 'ES256');
    await importSPKI(keys.publicKey, 'ES256');
  } catch (error) {
    throw new Error(
      `Invalid JWT keys: ${config.jwtPrivateKeyPath} must be a PKCS#8 EC P-256 private key ` +
        `(BEGIN PRIVATE KEY) and ${config.jwtPublicKeyPath} a matching SPKI public key ` +
        '(BEGIN PUBLIC KEY)',
      { cause: error },
    );
  }

  return keys;
}
