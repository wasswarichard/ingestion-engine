import { z } from 'zod';
import { ApiError } from './errors.js';
import { parse } from './validate.js';

const schema = z.object({
  batch: z.string('Expected a name.'),
  page: z.object({ limit: z.number('Expected a number.') }).optional(),
});

describe('parse', () => {
  it('returns the input as the schema describes it, without unknown fields', () => {
    expect(parse(schema, { batch: 'base', extra: 'SECRET' })).toEqual({
      batch: 'base',
    });
  });

  it('names each field that is wrong, by its path', () => {
    const attempt = () => parse(schema, { page: { limit: 'ten' } });

    expect(attempt).toThrow(ApiError);
    try {
      attempt();
    } catch (error) {
      expect(error).toMatchObject({
        code: 'validation_error',
        status: 400,
        message: 'The request is not valid.',
        details: [
          { path: 'batch', message: 'Expected a name.' },
          { path: 'page.limit', message: 'Expected a number.' },
        ],
      });
    }
  });

  it('never repeats what was sent', () => {
    try {
      parse(schema, { batch: { secret: 'SECRET' } });
      throw new Error('expected a refusal');
    } catch (error) {
      expect(JSON.stringify((error as ApiError).details)).not.toContain(
        'SECRET',
      );
    }
  });
});
