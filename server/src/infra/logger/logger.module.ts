import { Global, Module } from '@nestjs/common';
import { LOGGER, PinoLoggerService } from './pino-logger.service.js';

@Global()
@Module({
  providers: [PinoLoggerService, { provide: LOGGER, useExisting: PinoLoggerService }],
  exports: [LOGGER],
})
export class LoggerModule {}
