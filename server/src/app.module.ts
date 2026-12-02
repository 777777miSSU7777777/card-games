import { Module } from '@nestjs/common';
import { ConfigModule } from './infra/config/config.module.js';
import { DbModule } from './infra/db/db.module.js';
import { HealthController } from './infra/health/health.controller.js';
import { LOGGER, PinoLoggerService } from './infra/logger/pino-logger.service.js';

@Module({
  imports: [ConfigModule, DbModule],
  controllers: [HealthController],
  providers: [PinoLoggerService, { provide: LOGGER, useExisting: PinoLoggerService }],
  exports: [LOGGER],
})
export class AppModule {}
