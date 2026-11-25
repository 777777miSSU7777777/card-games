import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AuthUser, UserRole } from './auth.types.js';

export const ROLES_KEY = 'cg.roles';

export const Roles = (...roles: UserRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    if (request.user === undefined) {
      throw new Error('CurrentUser requires JwtAuthGuard');
    }
    return request.user;
  },
);
