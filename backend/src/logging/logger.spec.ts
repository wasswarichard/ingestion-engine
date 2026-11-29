import { Logger } from '@nestjs/common';
import {
  createLogger,
  logLevelsFor,
  REDACTED_KEYS,
  useJson,
} from './logger.js';

// Collects what the logger writes to standard output and standard error.
function captureOutput() {
  const lines: string[] = [];
  const collect = (chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  };
  vi.spyOn(process.stdout, 'write').mockImplementation(collect);
  vi.spyOn(process.stderr, 'write').mockImplementation(collect);
  return lines;
}

afterEach(() => {
  vi.restoreAllMocks();
  Logger.overrideLogger(true);
});

describe('logLevelsFor', () => {
  it.each([
    ['verbose', ['verbose', 'debug', 'log', 'warn', 'error', 'fatal']],
    ['debug', ['debug', 'log', 'warn', 'error', 'fatal']],
    ['log', ['log', 'warn', 'error', 'fatal']],
    ['warn', ['warn', 'error', 'fatal']],
    ['error', ['error', 'fatal']],
    ['fatal', ['fatal']],
  ])('%s writes that level and every more severe one', (level, expected) => {
    expect(logLevelsFor(level)).toEqual(expected);
  });

  it.each([[undefined], [''], ['loud']])(
    'falls back to the default for %s',
    (level) => {
      expect(logLevelsFor(level)).toEqual(['log', 'warn', 'error', 'fatal']);
    },
  );
});

describe('useJson', () => {
  it.each([
    [{ NODE_ENV: 'production' }, true],
    [{ NODE_ENV: 'development' }, false],
    [{}, false],
    [{ NODE_ENV: 'development', LOG_FORMAT: 'json' }, true],
    [{ NODE_ENV: 'production', LOG_FORMAT: 'text' }, false],
    [{ NODE_ENV: 'production', LOG_FORMAT: 'other' }, true],
  ])('%j gives %s', (env, expected) => {
    expect(useJson(env)).toBe(expected);
  });
});

describe('createLogger', () => {
  it('writes one JSON line with the fields at the top level', () => {
    const lines = captureOutput();
    Logger.overrideLogger(createLogger({ LOG_FORMAT: 'json' }));

    new Logger('Pipeline').log('Stage finished', { stage: 'land', loaded: 3 });

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      level: 'log',
      context: 'Pipeline',
      message: 'Stage finished',
      stage: 'land',
      loaded: 3,
    });
  });

  it('writes readable text outside the container', () => {
    const lines = captureOutput();
    Logger.overrideLogger(createLogger({ LOG_FORMAT: 'text' }));

    new Logger('Pipeline').log('Stage finished');

    expect(lines.join('')).toContain('Stage finished');
    expect(() => JSON.parse(lines[0])).toThrow();
  });

  it('writes nothing below the configured level', () => {
    const lines = captureOutput();
    Logger.overrideLogger(
      createLogger({ LOG_FORMAT: 'json', LOG_LEVEL: 'warn' }),
    );

    new Logger('Pipeline').log('not written');
    new Logger('Pipeline').warn('written');

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]).message).toBe('written');
  });

  it('never writes the content of a row, even when a whole row is logged', () => {
    const lines = captureOutput();
    Logger.overrideLogger(createLogger({ LOG_FORMAT: 'json' }));
    // Synthetic values; each stands for a field of the customer's export.
    const row = {
      id: 'TX1',
      raw: 'SECRET-RAW-LINE',
      name: 'SECRET-NAME',
      email: 'SECRET-EMAIL',
      iban: 'SECRET-IBAN',
      vatId: 'SECRET-VAT',
      contactPerson: 'SECRET-CONTACT',
      counterpartyName: 'SECRET-COUNTERPARTY',
      counterpartyIban: 'SECRET-COUNTERPARTY-IBAN',
      reference: 'SECRET-REFERENCE',
      nested: { sql: 'SECRET-SQL', parameters: ['SECRET-PARAMETER'] },
      bind: ['SECRET-BIND'],
      detail: 'SECRET-DETAIL',
    };

    new Logger('Pipeline').warn('Row rejected', row);

    const written = lines.join('');
    expect(written).not.toContain('SECRET');
    expect(JSON.parse(lines[0])).toMatchObject({ id: 'TX1' });
  });

  it('has a redaction entry for every field the test above uses', () => {
    expect([...REDACTED_KEYS].sort()).toEqual(
      [
        'bind',
        'contactPerson',
        'counterpartyIban',
        'counterpartyName',
        'detail',
        'email',
        'iban',
        'name',
        'parameters',
        'raw',
        'reference',
        'sql',
        'vatId',
      ].sort(),
    );
  });
});
