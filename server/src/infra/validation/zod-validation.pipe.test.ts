import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { ERR_VALIDATION, ZodValidationPipe } from './zod-validation.pipe.js';

test('returns the schema output for valid input', () => {
  const pipe = new ZodValidationPipe(z.object({ name: z.string().trim() }));
  assert.deepEqual(pipe.transform({ name: '  Alice  ' }), { name: 'Alice' });
});

test('rejects invalid input with 400 and the stable error contract', () => {
  const pipe = new ZodValidationPipe(z.object({ name: z.string().min(1).max(32) }));

  assert.throws(
    () => pipe.transform({ name: '' }),
    (error: unknown) => {
      assert.ok(error instanceof BadRequestException);
      assert.equal(error.getStatus(), 400);
      const response = error.getResponse() as { code: string; message: string };
      assert.equal(response.code, ERR_VALIDATION);
      assert.match(response.message, /name/);
      return true;
    },
  );
});

test('rejects a missing body with 400 and the stable error contract', () => {
  const pipe = new ZodValidationPipe(z.object({ name: z.string() }));

  assert.throws(
    () => pipe.transform(undefined),
    (error: unknown) => {
      assert.ok(error instanceof BadRequestException);
      assert.equal(error.getStatus(), 400);
      const response = error.getResponse() as { code: string; message: string };
      assert.equal(response.code, ERR_VALIDATION);
      assert.equal(typeof response.message, 'string');
      return true;
    },
  );
});
