import { poolSize, sequelizeOptions } from './sequelize.options.js';

describe('poolSize', () => {
  it('is ten connections when told nothing', () => {
    expect(poolSize(undefined)).toBe(10);
  });

  it.each([
    ['2', 2],
    ['25', 25],
  ])('takes %s from the environment', (text, expected) => {
    expect(poolSize(text)).toBe(expected);
  });

  // With one connection a load would wait for itself: one holds the
  // tenant's lock while the stages need another.
  it.each([['1'], ['0'], ['-3'], ['2.5'], ['many'], ['']])(
    'never goes below two: %j gives the default',
    (text) => {
      expect(poolSize(text)).toBe(10);
    },
  );
});

describe('sequelizeOptions', () => {
  it('sizes the pool from DB_POOL_MAX', () => {
    expect(sequelizeOptions({ DB_POOL_MAX: '4' }).pool).toEqual({
      max: 4,
      min: 0,
    });
    expect(sequelizeOptions({}).pool).toEqual({ max: 10, min: 0 });
  });
});
