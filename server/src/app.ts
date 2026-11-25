import fastifyCookie from '@fastify/cookie';
import type { LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { ProblemDetailsFilter } from './infra/errors/problem-details.filter.js';
import { LOGGER } from './infra/logger/pino-logger.service.js';

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    bufferLogs: true,
  });

  await app.register(fastifyCookie);

  const logger = app.get<LoggerService>(LOGGER);
  app.useLogger(logger);
  app.flushLogs();

  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  app.useGlobalFilters(app.get(ProblemDetailsFilter));

  return app;
}
