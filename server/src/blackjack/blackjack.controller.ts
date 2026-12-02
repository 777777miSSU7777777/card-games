import { Controller, Get, Headers, Param } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { extractBearerToken } from '../auth/bearer-token.js';
import { ZodValidationPipe } from '../infra/validation/zod-validation.pipe.js';
import { type RoomIdParams, roomIdParamsSchema } from '../rooms/rooms.schemas.js';
import { BlackjackService } from './blackjack.service.js';
import type { BlackjackResult } from './blackjack.types.js';

/** HTTP snapshot of a blackjack room; realtime updates are delivered over the WS gateway. */
@Controller('rooms')
export class BlackjackController {
  constructor(
    private readonly blackjackService: BlackjackService,
    private readonly authService: AuthService,
  ) {}

  @Get(':id/blackjack')
  async get(
    @Headers('authorization') authorization: string | undefined,
    @Param(new ZodValidationPipe(roomIdParamsSchema)) params: RoomIdParams,
  ): Promise<BlackjackResult> {
    const user = await this.authenticate(authorization);
    const game = await this.blackjackService.getState(user, params.id);
    return { game };
  }

  private async authenticate(authorization: string | undefined): Promise<AuthUser> {
    return this.authService.authenticate(extractBearerToken(authorization));
  }
}
