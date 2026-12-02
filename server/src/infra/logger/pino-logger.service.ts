import { Inject, Injectable, type LoggerService } from '@nestjs/common';
import pino, { type Logger } from 'pino';
import { APP_CONFIG, type AppConfig, type LogLevel } from '../config/app-config.js';

/** Injection token, so consumers depend on LoggerService instead of the pino implementation. */
export const LOGGER = Symbol('LOGGER');

@Injectable()
export class PinoLoggerService implements LoggerService {
  private readonly logger: Logger;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.logger = pino({
      level: config.logLevel,
      base: { service: 'card-games', env: config.nodeEnv },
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
    const fields: Record<string, unknown> = {};
    const text =
      message instanceof Error
        ? message.message
        : typeof message === 'string'
          ? message
          : (JSON.stringify(message) ?? String(message));

    if (message instanceof Error) {
      fields.err = message;
    }

    const context = params.at(-1);
    if (typeof context === 'string') {
      fields.context = context;
    }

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
