import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RoomsModule } from '../rooms/rooms.module.js';
import { BlackjackController } from './blackjack.controller.js';
import { cryptoRandomInt } from './blackjack.engine.js';
import { BlackjackGateway } from './blackjack.gateway.js';
import { BLACKJACK_RANDOM, BlackjackService } from './blackjack.service.js';
import { GAME_STORE, RedisGameStore } from './blackjack.store.js';

@Module({
  imports: [AuthModule, RoomsModule],
  controllers: [BlackjackController],
  providers: [
    BlackjackService,
    BlackjackGateway,
    RedisGameStore,
    { provide: GAME_STORE, useExisting: RedisGameStore },
    { provide: BLACKJACK_RANDOM, useValue: cryptoRandomInt },
  ],
})
export class BlackjackModule {}
