import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module.js';
import { REDIS } from '../redis/redis.module.js';

export interface HealthResponse {
  readonly status: 'ok';
  readonly database: 'up';
  readonly redis: 'up';
}

@Controller('health')
export class HealthController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async check(): Promise<HealthResponse> {
    const database = await isDatabaseUp(this.pool);
    const redis = await isRedisUp(this.redis);

    if (!database || !redis) {
      throw new ServiceUnavailableException({
        status: 'error',
        database: database ? 'up' : 'down',
        redis: redis ? 'up' : 'down',
      });
    }

    return { status: 'ok', database: 'up', redis: 'up' };
  }
}

async function isDatabaseUp(pool: Pool): Promise<boolean> {
  try {
    await pool.query('select 1');
    return true;
  } catch {
    return false;
  }
}

async function isRedisUp(client: Redis): Promise<boolean> {
  try {
    return (await client.ping()) === 'PONG';
  } catch {
    return false;
  }
}
