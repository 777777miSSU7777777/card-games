import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AUTH_COOKIE } from './auth.constants.js';
import { ROLES_KEY } from './auth.decorators.js';
import type { AuthUser, UserRole } from './auth.types.js';
import { TokenService } from './token.service.js';

interface RequestWithUser extends FastifyRequest {
  user?: AuthUser;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const cookies = (request as FastifyRequest & { cookies?: Record<string, string> }).cookies;
    const token = cookies?.[AUTH_COOKIE];
    if (token === undefined) {
      throw new UnauthorizedException({ code: 'ERR_UNAUTHORIZED' });
    }
    request.user = await this.tokens.verify(token);
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles === undefined || roles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const role = request.user?.role;
    if (role === undefined || !roles.includes(role)) {
      throw new ForbiddenException({ code: 'ERR_FORBIDDEN' });
    }
    return true;
  }
}
