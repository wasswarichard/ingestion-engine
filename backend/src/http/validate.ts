/**
 * Checking what a client sent. Every input of the API goes through a zod
 * schema here before anything uses it.
 */
import type { z } from 'zod';
import { ApiError } from './errors.js';

/**
 * Checks an input against its schema.
 *
 * @returns The input as the schema describes it; unknown fields are gone.
 * @throws ApiError `validation_error`, naming each field that is wrong.
 *   The message says what was expected and never repeats what was sent.
 */
export function parse<S extends z.ZodType>(
  schema: S,
  input: unknown,
): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }
  throw new ApiError(
    'validation_error',
    'The request is not valid.',
    result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  );
}
