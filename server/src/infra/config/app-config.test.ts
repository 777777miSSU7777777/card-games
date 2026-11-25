import { describe, expect, it } from 'vitest';
import { loadAppConfig } from './app-config.js';

const baseEnv = {
  DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/card_games',
  JWT_PRIVATE_KEY_PATH: './keys/jwt-private.pem',
  JWT_PUBLIC_KEY_PATH: './keys/jwt-public.pem',
};

describe('loadAppConfig', () => {
  it('applies defaults for optional values', () => {
    expect(loadAppConfig(baseEnv)).toEqual({
      nodeEnv: 'development',
      port: 8080,
      logLevel: 'info',
      databaseUrl: baseEnv.DATABASE_URL,
      jwtPrivateKeyPath: baseEnv.JWT_PRIVATE_KEY_PATH,
      jwtPublicKeyPath: baseEnv.JWT_PUBLIC_KEY_PATH,
      cookieSecure: false,
    });
  });

  it('reads overrides from the environment', () => {
    expect(
      loadAppConfig({
        ...baseEnv,
        NODE_ENV: 'production',
        PORT: '3000',
        LOG_LEVEL: 'debug',
        COOKIE_SECURE: 'true',
      }),
    ).toMatchObject({
      nodeEnv: 'production',
      port: 3000,
      logLevel: 'debug',
      cookieSecure: true,
    });
  });

  it('requires DATABASE_URL', () => {
    expect(() =>
      loadAppConfig({
        JWT_PRIVATE_KEY_PATH: baseEnv.JWT_PRIVATE_KEY_PATH,
        JWT_PUBLIC_KEY_PATH: baseEnv.JWT_PUBLIC_KEY_PATH,
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('requires JWT key paths', () => {
    expect(() => loadAppConfig({ DATABASE_URL: baseEnv.DATABASE_URL })).toThrow(
      /JWT_PRIVATE_KEY_PATH/,
    );
  });

  it('rejects a non-numeric port', () => {
    expect(() => loadAppConfig({ ...baseEnv, PORT: 'eighty' })).toThrow(
      'Invalid environment configuration',
    );
  });

  it('rejects an unknown log level', () => {
    expect(() => loadAppConfig({ ...baseEnv, LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });
});
