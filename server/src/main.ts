import 'reflect-metadata';
import type { LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import pino from 'pino';
import { AppModule } from './app.module.js';
import { APP_CONFIG, type AppConfig } from './infra/config/app-config.js';
import { ProblemDetailsFilter } from './infra/errors/problem-details.filter.js';
import { LOGGER } from './infra/logger/pino-logger.service.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    bufferLogs: true,
  });

  const logger = app.get<LoggerService>(LOGGER);
  app.useLogger(logger);
  app.flushLogs();

  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  app.useGlobalFilters(app.get(ProblemDetailsFilter));
  app.enableShutdownHooks();

  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.port, '0.0.0.0');
  logger.log(`Server listening on http://0.0.0.0:${config.port}`, 'Bootstrap');
}

bootstrap().catch((error: unknown) => {
  pino({ level: 'fatal' }).fatal({ err: error }, 'Failed to start server');
  process.exitCode = 1;
});
