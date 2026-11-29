import { ConsoleLogger, type LogLevel } from '@nestjs/common';

// From least to most severe. LOG_LEVEL names the least severe level that
// is still written.
const LEVELS: LogLevel[] = [
  'verbose',
  'debug',
  'log',
  'warn',
  'error',
  'fatal',
];

export const DEFAULT_LOG_LEVEL: LogLevel = 'log';

// Field names whose values are never written to a log, wherever they appear
// in a logged object. A log line is meant to carry ids and counts; this
// list is the safety net for the day somebody logs a whole row or a whole
// database error (which carries the statement and its values).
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

// The levels that are written for a configured level: that level and every
// more severe one. An unknown or missing value means the default.
export function logLevelsFor(level: string | undefined): LogLevel[] {
  const index = LEVELS.indexOf(level as LogLevel);
  const from = index === -1 ? LEVELS.indexOf(DEFAULT_LOG_LEVEL) : index;
  return LEVELS.slice(from);
}

// JSON lines where a machine reads the log (the container), readable lines
// where a person does (development). LOG_FORMAT overrides the choice.
export function useJson(env: NodeJS.ProcessEnv): boolean {
  if (env.LOG_FORMAT === 'json') {
    return true;
  }
  if (env.LOG_FORMAT === 'text') {
    return false;
  }
  return env.NODE_ENV === 'production';
}

// The one logger of the application. Classes log through NestJS's Logger
// with a message and an object of fields:
//
//   this.logger.log('Stage finished', { runId, stage, loaded: 1690 });
//
// In JSON the fields become top-level properties of the line.
export function createLogger(env: NodeJS.ProcessEnv = process.env) {
  return new ConsoleLogger({
    json: useJson(env),
    logLevels: logLevelsFor(env.LOG_LEVEL),
    flattenParams: true,
    redact: REDACTED_KEYS,
  });
}
