import { failureFields, STALLED_TOO_OFTEN } from './load.worker.js';

const job = (attemptsMade: number) => ({
  id: 'load_t_base',
  data: { tenantId: 't', batch: 'base' },
  attemptsMade,
});

describe('failureFields', () => {
  it('says that an unexpected failure will be tried again while attempts remain', () => {
    expect(failureFields(job(1), new TypeError('SECRET'), 3)).toEqual({
      jobId: 'load_t_base',
      tenantId: 't',
      batch: 'base',
      attempt: 1,
      reason: 'TypeError',
      willRetry: true,
    });
  });

  it('says that the last attempt will not be tried again', () => {
    expect(failureFields(job(3), new Error('x'), 3)).toMatchObject({
      attempt: 3,
      willRetry: false,
    });
  });

  it('says that a failure trying again cannot repair will not be tried again', () => {
    const error = new Error('x');
    error.name = 'UnrecoverableError';

    expect(failureFields(job(1), error, 3)).toMatchObject({ willRetry: false });
  });

  it('says that a load given up after too many takeovers will not be tried again', () => {
    expect(
      failureFields(job(1), new Error(STALLED_TOO_OFTEN), 3),
    ).toMatchObject({ willRetry: false });
  });

  it('never carries the message of the error', () => {
    expect(
      JSON.stringify(failureFields(job(1), new Error('SECRET'), 3)),
    ).not.toContain('SECRET');
  });

  it('copes with a failure the queue reports without its job', () => {
    expect(failureFields(undefined, new Error('x'), 3)).toEqual({
      reason: 'Error',
      willRetry: false,
    });
  });
});
