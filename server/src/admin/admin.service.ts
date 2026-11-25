import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { desc } from 'drizzle-orm';
import { type Database, DB } from '../infra/db/db.module.js';
import { invites } from '../infra/db/schema.js';

export interface InviteSummary {
  readonly code: string;
  readonly createdBy: string | null;
  readonly usedBy: string | null;
  readonly createdAt: Date;
  readonly usedAt: Date | null;
}

@Injectable()
export class AdminService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async createInvites(adminId: string, count: number): Promise<string[]> {
    const codes = Array.from({ length: count }, () => randomBytes(6).toString('base64url'));
    const rows = await this.db
      .insert(invites)
      .values(codes.map((code) => ({ code, createdBy: adminId })))
      .returning({ code: invites.code });
    return rows.map((row) => row.code);
  }

  listInvites(): Promise<InviteSummary[]> {
    return this.db
      .select({
        code: invites.code,
        createdBy: invites.createdBy,
        usedBy: invites.usedBy,
        createdAt: invites.createdAt,
        usedAt: invites.usedAt,
      })
      .from(invites)
      .orderBy(desc(invites.createdAt))
      .limit(50);
  }
}
