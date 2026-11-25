import 'reflect-metadata';
import type { LoggerService } from '@nestjs/common';
import pino from 'pino';
import { createApp } from './app.js';
import { APP_CONFIG, type AppConfig } from './infra/config/app-config.js';
import { LOGGER } from './infra/logger/pino-logger.service.js';

async function bootstrap(): Promise<void> {
  const app = await createApp();
  app.enableShutdownHooks();

  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.port, '0.0.0.0');

  app
    .get<LoggerService>(LOGGER)
    .log(`Server listening on http://0.0.0.0:${config.port}`, 'Bootstrap');
}

bootstrap().catch((error: unknown) => {
  pino({ level: 'fatal' }).fatal({ err: error }, 'Failed to start server');
  process.exitCode = 1;
});
