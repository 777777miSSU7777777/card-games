import { describe, expect, it } from 'vitest';
import { loadAppConfig } from './app-config.js';

describe('loadAppConfig', () => {
  it('applies defaults for an empty environment', () => {
    expect(loadAppConfig({})).toEqual({
      nodeEnv: 'development',
      port: 8080,
      logLevel: 'info',
    });
  });

  it('reads overrides from the environment', () => {
    expect(loadAppConfig({ NODE_ENV: 'production', PORT: '3000', LOG_LEVEL: 'debug' })).toEqual({
      nodeEnv: 'production',
      port: 3000,
      logLevel: 'debug',
    });
  });

  it('rejects a non-numeric port', () => {
    expect(() => loadAppConfig({ PORT: 'eighty' })).toThrow('Invalid environment configuration');
  });

  it('rejects an unknown log level', () => {
    expect(() => loadAppConfig({ LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });
});
