import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Machine-readable code returned for every request body rejected by validation. */
export const ERR_VALIDATION = 'ERR_VALIDATION';

/**
 * Validates a request value with a zod schema and replaces it with the parsed output.
 *
 * On failure it raises a 400 with the stable `{ code, message }` contract, so clients
 * never see framework-specific validation payloads.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        code: ERR_VALIDATION,
        message: formatIssues(result.error.issues),
      });
    }

    return result.data;
  }
}

function formatIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string {
  return issues
    .map((issue) => {
      const path = issue.path.map(String).join('.') || '(root)';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}
