import { ConsoleLogger, type LogLevel } from '@nestjs/common';

// From least to most severe.
const LEVELS: LogLevel[] = [
  'verbose',
  'debug',
  'log',
  'warn',
  'error',
  'fatal',
];

export const DEFAULT_LOG_LEVEL: LogLevel = 'log';

// Masked wherever they appear in a logged object: the safety net for the day
// somebody logs a whole row or a whole database error.
export const REDACTED_KEYS = [
  'raw',
  'name',
  'email',
  'iban',
  'vatId',
  'contactPerson',
  'counterpartyName',
  'counterpartyIban',
  'reference',
  'sql',
  'parameters',
  'bind',
  'detail',
];

// An unknown or missing value means the default.
export function logLevelsFor(level: string | undefined): LogLevel[] {
  const index = LEVELS.indexOf(level as LogLevel);
  const from = index === -1 ? LEVELS.indexOf(DEFAULT_LOG_LEVEL) : index;
  return LEVELS.slice(from);
}

// JSON where a machine reads the log (the container), text where a person
// does. LOG_FORMAT overrides.
export function useJson(env: NodeJS.ProcessEnv): boolean {
  if (env.LOG_FORMAT === 'json') {
    return true;
  }
  if (env.LOG_FORMAT === 'text') {
    return false;
  }
  return env.NODE_ENV === 'production';
}

// Fields passed with a message become top-level properties of the JSON line.
export function createLogger(env: NodeJS.ProcessEnv = process.env) {
  return new ConsoleLogger({
    json: useJson(env),
    logLevels: logLevelsFor(env.LOG_LEVEL),
    flattenParams: true,
    redact: REDACTED_KEYS,
  });
}
