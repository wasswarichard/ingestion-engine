import { DEFAULT_DATABASE_URL, databaseUrl } from './database.config.js';

describe('databaseUrl', () => {
  afterEach(() => {
    delete process.env.DATABASE_URL;
  });

  it('is the Compose database when nothing is configured', () => {
    delete process.env.DATABASE_URL;

    expect(databaseUrl()).toBe(DEFAULT_DATABASE_URL);
  });

  it('is DATABASE_URL when it is set', () => {
    process.env.DATABASE_URL = 'postgres://u:p@db:5432/x';

    expect(databaseUrl()).toBe('postgres://u:p@db:5432/x');
  });
});
