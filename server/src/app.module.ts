import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { BlackjackModule } from './blackjack/blackjack.module.js';
import { ConfigModule } from './infra/config/config.module.js';
import { DbModule } from './infra/db/db.module.js';
import { HealthController } from './infra/health/health.controller.js';
import { LoggerModule } from './infra/logger/logger.module.js';
import { RedisModule } from './infra/redis/redis.module.js';
import { RoomsModule } from './rooms/rooms.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggerModule,
    DbModule,
    RedisModule,
    AuthModule,
    RoomsModule,
    BlackjackModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
