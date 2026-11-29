/**
 * The system's logger: one line per event on standard output, with ids and
 * counts only. Sits in the logging layer and is created once per process at
 * start-up.
 */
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

/** The least severe level written when `LOG_LEVEL` does not name one. */
export const DEFAULT_LOG_LEVEL: LogLevel = 'log';

/**
 * Field names whose values are masked wherever they appear in a logged
 * object. The safety net for the day somebody logs a whole row or a whole
 * database error.
 */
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

/**
 * Lists the log levels to write: the given one and every more severe one.
 *
 * @param level The value of `LOG_LEVEL`. An unknown or missing value means
 * {@link DEFAULT_LOG_LEVEL}.
 */
export function logLevelsFor(level: string | undefined): LogLevel[] {
  const index = LEVELS.indexOf(level as LogLevel);
  const from = index === -1 ? LEVELS.indexOf(DEFAULT_LOG_LEVEL) : index;
  return LEVELS.slice(from);
}

/**
 * Decides whether log lines are JSON or text: JSON where a machine reads
 * the log (`NODE_ENV` is `production`, as in the container), text where a
 * person does. `LOG_FORMAT` set to `json` or `text` overrides.
 */
export function useJson(env: NodeJS.ProcessEnv): boolean {
  if (env.LOG_FORMAT === 'json') {
    return true;
  }
  if (env.LOG_FORMAT === 'text') {
    return false;
  }
  return env.NODE_ENV === 'production';
}

/**
 * Creates the logger every process of the system writes through. Fields
 * passed with a message become top-level properties of the JSON line, and
 * the {@link REDACTED_KEYS} are masked.
 */
export function createLogger(env: NodeJS.ProcessEnv = process.env) {
  return new ConsoleLogger({
    json: useJson(env),
    logLevels: logLevelsFor(env.LOG_LEVEL),
    flattenParams: true,
    redact: REDACTED_KEYS,
  });
}
