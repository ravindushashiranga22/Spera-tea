import pino from 'pino';

/**
 * Logging interface used across the API. Never pass passwords, tokens, cookies or connection strings;
 * the pino logger additionally redacts the usual suspects as a safety net.
 */
export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export const REDACT_PATHS = [
  'password',
  'newPassword',
  'currentPassword',
  'temporaryPassword',
  'passwordHash',
  'token',
  'cookie',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.temporaryPassword',
  '*.passwordHash',
  '*.token',
  '*.cookie',
  'headers.cookie',
  'headers.authorization',
  'headers["set-cookie"]',
];

export function createLogger(level: string): Logger {
  const p = pino({ level, redact: { paths: REDACT_PATHS, censor: '[redacted]' }, base: { app: 'spera-tea-api' } });
  return {
    info: (msg, meta) => p.info(meta ?? {}, msg),
    warn: (msg, meta) => p.warn(meta ?? {}, msg),
    error: (msg, meta) => p.error(meta ?? {}, msg),
  };
}

/** Plain JSON-lines logger for CLIs. */
const write = (level: string, msg: string, meta?: Record<string, unknown>) => {
  const line = JSON.stringify({ level, time: new Date().toISOString(), msg, ...meta });
  if (level === 'error') console.error(line);
  else console.log(line);
};

export const consoleLogger: Logger = {
  info: (m, meta) => write('info', m, meta),
  warn: (m, meta) => write('warn', m, meta),
  error: (m, meta) => write('error', m, meta),
};

export const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };
