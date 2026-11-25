import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards.js';
import type { AuthUser } from '../auth/auth.types.js';
import { ZodValidationPipe } from '../infra/validation/zod-validation.pipe.js';
import { type CreateInvitesInput, createInvitesSchema } from './admin.schemas.js';
import { AdminService, type InviteSummary } from './admin.service.js';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Post('invites')
  async createInvites(
    @Body(new ZodValidationPipe(createInvitesSchema)) body: CreateInvitesInput,
    @CurrentUser() admin: AuthUser,
  ): Promise<{ codes: string[] }> {
    return { codes: await this.admin.createInvites(admin.id, body.count) };
  }

  @Get('invites')
  async listInvites(): Promise<{ invites: InviteSummary[] }> {
    return { invites: await this.admin.listInvites() };
  }
}
