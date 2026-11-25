import { Module } from '@nestjs/common';
import { ConfigModule } from './infra/config/config.module.js';
import { ProblemDetailsFilter } from './infra/errors/problem-details.filter.js';
import { HealthController } from './infra/health/health.controller.js';
import { LOGGER, PinoLoggerService } from './infra/logger/pino-logger.service.js';

@Module({
  imports: [ConfigModule],
  controllers: [HealthController],
  providers: [
    PinoLoggerService,
    { provide: LOGGER, useExisting: PinoLoggerService },
    ProblemDetailsFilter,
  ],
  exports: [LOGGER, ProblemDetailsFilter],
})
export class AppModule {}
