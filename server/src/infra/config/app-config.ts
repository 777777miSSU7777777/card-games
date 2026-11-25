import { z } from 'zod';

export const APP_CONFIG = Symbol('APP_CONFIG');

const logLevelSchema = z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']);
const booleanSchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
  LOG_LEVEL: logLevelSchema.default('info'),
  DATABASE_URL: z.string().min(1),
  JWT_PRIVATE_KEY_PATH: z.string().min(1),
  JWT_PUBLIC_KEY_PATH: z.string().min(1),
  COOKIE_SECURE: booleanSchema,
});

export type LogLevel = z.infer<typeof logLevelSchema>;
export type NodeEnv = 'development' | 'test' | 'production';

export interface AppConfig {
  readonly nodeEnv: NodeEnv;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly databaseUrl: string;
  readonly jwtPrivateKeyPath: string;
  readonly jwtPublicKeyPath: string;
  readonly cookieSecure: boolean;
}

export function loadAppConfig(env: NodeJS.ProcessEnv): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    logLevel: result.data.LOG_LEVEL,
    databaseUrl: result.data.DATABASE_URL,
    jwtPrivateKeyPath: result.data.JWT_PRIVATE_KEY_PATH,
    jwtPublicKeyPath: result.data.JWT_PUBLIC_KEY_PATH,
    cookieSecure: result.data.COOKIE_SECURE,
  };
}
