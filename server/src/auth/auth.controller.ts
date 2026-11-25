import { Body, Controller, Get, HttpCode, Inject, Post, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { APP_CONFIG, type AppConfig } from '../infra/config/app-config.js';
import { ZodValidationPipe } from '../infra/validation/zod-validation.pipe.js';
import { AUTH_COOKIE, SESSION_TTL_SECONDS } from './auth.constants.js';
import { CurrentUser } from './auth.decorators.js';
import { JwtAuthGuard } from './auth.guards.js';
import {
  type LoginInput,
  loginSchema,
  type RegisterInput,
  registerSchema,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import type { AuthUser, UserProfile } from './auth.types.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('register')
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
  ): Promise<UserProfile> {
    return this.auth.register(body);
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ user: UserProfile }> {
    const { user, token } = await this.auth.login(body);
    reply.setCookie(AUTH_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.cookieSecure,
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });
    return { user };
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) reply: FastifyReply): void {
    reply.clearCookie(AUTH_COOKIE, { path: '/' });
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthUser): Promise<UserProfile> {
    return this.auth.me(user.id);
  }
}
