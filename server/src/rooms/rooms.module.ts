import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RoomEventsService } from './room-events.service.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsGateway } from './rooms.gateway.js';
import { RoomsService } from './rooms.service.js';

@Module({
  imports: [AuthModule],
  controllers: [RoomsController],
  providers: [RoomsService, RoomEventsService, RoomsGateway],
  exports: [RoomsService, RoomEventsService],
})
export class RoomsModule {}
