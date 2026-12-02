import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { extractBearerToken } from '../auth/bearer-token.js';
import { ZodValidationPipe } from '../infra/validation/zod-validation.pipe.js';
import {
  type CreateRoomBody,
  createRoomBodySchema,
  type JoinRoomBody,
  joinRoomBodySchema,
  type RoomIdParams,
  type RoomMemberParams,
  roomIdParamsSchema,
  roomMemberParamsSchema,
} from './rooms.schemas.js';
import { RoomsService } from './rooms.service.js';
import type { RoomResult, RoomsResult } from './rooms.types.js';

@Controller('rooms')
export class RoomsController {
  constructor(
    private readonly roomsService: RoomsService,
    private readonly authService: AuthService,
  ) {}

  @Post()
  async create(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(createRoomBodySchema)) body: CreateRoomBody,
  ): Promise<RoomResult> {
    const user = await this.authenticate(authorization);
    return this.roomsService.create(user, body);
  }

  @Get()
  async list(@Headers('authorization') authorization: string | undefined): Promise<RoomsResult> {
    const user = await this.authenticate(authorization);
    return this.roomsService.list(user);
  }

  @Get(':id')
  async get(
    @Headers('authorization') authorization: string | undefined,
    @Param(new ZodValidationPipe(roomIdParamsSchema)) params: RoomIdParams,
  ): Promise<RoomResult> {
    const user = await this.authenticate(authorization);
    return this.roomsService.get(user, params.id);
  }

  @Post('join')
  @HttpCode(HttpStatus.OK)
  async join(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(joinRoomBodySchema)) body: JoinRoomBody,
  ): Promise<RoomResult> {
    const user = await this.authenticate(authorization);
    return this.roomsService.join(user, body);
  }

  @Post(':id/leave')
  @HttpCode(HttpStatus.NO_CONTENT)
  async leave(
    @Headers('authorization') authorization: string | undefined,
    @Param(new ZodValidationPipe(roomIdParamsSchema)) params: RoomIdParams,
  ): Promise<void> {
    const user = await this.authenticate(authorization);
    await this.roomsService.leave(user, params.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Headers('authorization') authorization: string | undefined,
    @Param(new ZodValidationPipe(roomIdParamsSchema)) params: RoomIdParams,
  ): Promise<void> {
    const user = await this.authenticate(authorization);
    await this.roomsService.deleteRoom(user, params.id);
  }

  @Delete(':id/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async kick(
    @Headers('authorization') authorization: string | undefined,
    @Param(new ZodValidationPipe(roomMemberParamsSchema)) params: RoomMemberParams,
  ): Promise<void> {
    const user = await this.authenticate(authorization);
    await this.roomsService.kickMember(user, params.id, params.userId);
  }

  private async authenticate(authorization: string | undefined): Promise<AuthUser> {
    return this.authService.authenticate(extractBearerToken(authorization));
  }
}
