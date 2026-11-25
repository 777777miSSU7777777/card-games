import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe.js';

const schema = z.object({ name: z.string().min(2) });
const pipe = new ZodValidationPipe(schema);

describe('ZodValidationPipe', () => {
  it('returns the parsed payload and drops unknown keys', () => {
    expect(pipe.transform({ name: 'ok', extra: true })).toEqual({ name: 'ok' });
  });

  it('throws ERR_VALIDATION with field details', () => {
    let caught: unknown;
    try {
      pipe.transform({ name: 'x' });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(BadRequestException);
    expect((caught as BadRequestException).getResponse()).toMatchObject({
      code: 'ERR_VALIDATION',
      message: expect.stringContaining('name'),
    });
  });
});
