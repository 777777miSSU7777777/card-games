import { Module } from '@nestjs/common';
import { ConfigModule } from './infra/config/config.module.js';
import { DbModule } from './infra/db/db.module.js';
import { HealthController } from './infra/health/health.controller.js';
import { LoggerModule } from './infra/logger/logger.module.js';
import { RedisModule } from './infra/redis/redis.module.js';

@Module({
  imports: [ConfigModule, LoggerModule, DbModule, RedisModule],
  controllers: [HealthController],
})
export class AppModule {}
