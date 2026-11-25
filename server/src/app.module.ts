import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ConfigModule } from './infra/config/config.module.js';
import { DbModule } from './infra/db/db.module.js';
import { ProblemDetailsFilter } from './infra/errors/problem-details.filter.js';
import { HealthController } from './infra/health/health.controller.js';
import { LOGGER, PinoLoggerService } from './infra/logger/pino-logger.service.js';

@Module({
  imports: [ConfigModule, DbModule, AuthModule, AdminModule],
  controllers: [HealthController],
  providers: [
    PinoLoggerService,
    { provide: LOGGER, useExisting: PinoLoggerService },
    ProblemDetailsFilter,
  ],
  exports: [LOGGER, ProblemDetailsFilter],
})
export class AppModule {}
