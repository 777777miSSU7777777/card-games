import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../infra/validation/zod-validation.pipe.js';
import {
  type LoginBody,
  loginBodySchema,
  type RegisterBody,
  registerBodySchema,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import type { LoginResult, MeResult, RegisterResult } from './auth.types.js';
import { extractBearerToken } from './bearer-token.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(
    @Body(new ZodValidationPipe(registerBodySchema)) body: RegisterBody,
  ): Promise<RegisterResult> {
    return this.authService.register(body);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body(new ZodValidationPipe(loginBodySchema)) body: LoginBody): Promise<LoginResult> {
    return this.authService.login(body);
  }

  @Get('me')
  async me(@Headers('authorization') authorization: string | undefined): Promise<MeResult> {
    const user = await this.authService.authenticate(extractBearerToken(authorization));
    return { user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Headers('authorization') authorization: string | undefined): Promise<void> {
    await this.authService.logout(extractBearerToken(authorization));
  }
}
