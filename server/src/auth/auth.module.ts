import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../infra/config/app-config.js';
import { AuthController } from './auth.controller.js';
import { JwtAuthGuard, RolesGuard } from './auth.guards.js';
import { AuthService } from './auth.service.js';
import { JWT_KEYS, type JwtKeys, loadJwtKeys } from './jwt-keys.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

@Module({
  controllers: [AuthController],
  providers: [
    PasswordService,
    TokenService,
    AuthService,
    JwtAuthGuard,
    RolesGuard,
    {
      provide: JWT_KEYS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Promise<JwtKeys> => loadJwtKeys(config),
    },
  ],
  exports: [JwtAuthGuard, RolesGuard, PasswordService, TokenService],
})
export class AuthModule {}
