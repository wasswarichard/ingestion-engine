import { answers, notReachable } from './ready.controller.js';

describe('answers', () => {
  it('is true when the dependency answers', async () => {
    expect(await answers(() => Promise.resolve('pong'))).toBe(true);
  });

  it('is false when the dependency fails', async () => {
    expect(await answers(() => Promise.reject(new Error('refused')))).toBe(
      false,
    );
  });

  it('is false when the dependency takes too long', async () => {
    const never = () => new Promise(() => undefined);

    expect(await answers(never, 20)).toBe(false);
  });
});

describe('notReachable', () => {
  it('says nothing when everything answered', () => {
    expect(notReachable({ database: true, queue: true })).toBeNull();
  });

  it.each([
    [false, true, 'Not ready: the database cannot be reached.'],
    [true, false, 'Not ready: the queue cannot be reached.'],
    [false, false, 'Not ready: the database and the queue cannot be reached.'],
  ])('names what is down (database %s, queue %s)', (database, queue, text) => {
    expect(notReachable({ database, queue })).toBe(text);
  });
});
