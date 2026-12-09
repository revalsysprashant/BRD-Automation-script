import pino from 'pino';
import { config } from './config.js';

export const rootLogger = pino({
  level: config.logLevel,
  timestamp: pino.stdTimeFunctions.isoTime,
  transport:
    process.env.CI === 'true'
      ? undefined
      : {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
            ignore: 'pid,hostname',
          },
        },
});

export type Logger = pino.Logger;

export function childLogger(bindings: Record<string, string>): Logger {
  return rootLogger.child(bindings);
}
