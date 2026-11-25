import { Inject, Injectable, type LoggerService } from '@nestjs/common';
import pino, { type Logger } from 'pino';
import { APP_CONFIG, type AppConfig, type LogLevel } from '../config/app-config.js';

/** Injection token, so consumers depend on LoggerService instead of the pino implementation. */
export const LOGGER = Symbol('LOGGER');

@Injectable()
export class PinoLoggerService implements LoggerService {
  readonly logger: Logger;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.logger = pino({
      level: config.logLevel,
      base: { service: 'cg-server', env: config.nodeEnv },
    });
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('info', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('error', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('warn', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('trace', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('fatal', message, optionalParams);
  }

  private emit(level: LogLevel, message: unknown, params: readonly unknown[]): void {
    const { text, fields } = describe(level, message, params);
    switch (level) {
      case 'fatal':
        this.logger.fatal(fields, text);
        break;
      case 'error':
        this.logger.error(fields, text);
        break;
      case 'warn':
        this.logger.warn(fields, text);
        break;
      case 'info':
        this.logger.info(fields, text);
        break;
      case 'debug':
        this.logger.debug(fields, text);
        break;
      case 'trace':
        this.logger.trace(fields, text);
        break;
    }
  }
}

/**
 * Nest calls loggers as either `(message, context)` or `(message, stack, context)`,
 * so the last string argument is treated as the context and the error object is kept
 * in the structured `err` field for pino.
 */
function describe(
  level: LogLevel,
  message: unknown,
  params: readonly unknown[],
): { text: string; fields: Record<string, unknown> } {
  const fields: Record<string, unknown> = {};
  const strings: string[] = [];
  let text = '';

  if (typeof message === 'string') {
    text = message;
  } else if (message instanceof Error) {
    text = message.message;
    fields.err = message;
  } else if (typeof message === 'object' && message !== null) {
    text = JSON.stringify(message);
  } else if (message !== undefined && message !== null) {
    text = String(message);
  }

  for (const param of params) {
    if (param instanceof Error) {
      fields.err = param;
      continue;
    }
    if (typeof param === 'string') {
      strings.push(param);
      continue;
    }
    if (typeof param === 'object' && param !== null) {
      Object.assign(fields, param);
      continue;
    }
    if (param !== undefined && param !== null) {
      fields.param = param;
    }
  }

  const context = strings.at(-1);
  if (context !== undefined) {
    fields.context = context;
  }
  if (level === 'error' && strings.length > 1 && !('err' in fields)) {
    fields.stack = strings[0];
  }

  return { text, fields };
}
