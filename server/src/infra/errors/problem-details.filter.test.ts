import { type ArgumentsHost, HttpException, HttpStatus, type LoggerService } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PROBLEM_CONTENT_TYPE, ProblemDetailsFilter } from './problem-details.filter.js';

function createHarness() {
  const reply = {
    status: vi.fn(),
    header: vi.fn(),
    send: vi.fn(),
  };
  reply.status.mockReturnValue(reply);
  reply.header.mockReturnValue(reply);

  const request = { method: 'GET', url: '/api/v1/missing' };
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => reply,
    }),
  } as unknown as ArgumentsHost;

  const logger = { error: vi.fn(), warn: vi.fn() } as unknown as LoggerService;

  return { filter: new ProblemDetailsFilter(logger), host, reply, logger };
}

describe('ProblemDetailsFilter', () => {
  it('maps unknown errors to a 500 problem without leaking details', () => {
    const { filter, host, reply, logger } = createHarness();

    filter.catch(new Error('connection refused'), host);

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(reply.header).toHaveBeenCalledWith('content-type', PROBLEM_CONTENT_TYPE);
    expect(reply.send).toHaveBeenCalledWith({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'ERR_INTERNAL',
    });
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('keeps the machine code from an HttpException payload', () => {
    const { filter, host, reply, logger } = createHarness();
    const exception = new HttpException(
      { code: 'ERR_TABLE_FULL', message: 'Table is full' },
      HttpStatus.CONFLICT,
    );

    filter.catch(exception, host);

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(reply.send).toHaveBeenCalledWith({
      type: 'about:blank',
      title: 'Conflict',
      status: HttpStatus.CONFLICT,
      code: 'ERR_TABLE_FULL',
      detail: 'Table is full',
    });
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('falls back to a generic code for string HttpExceptions', () => {
    const { filter, host, reply } = createHarness();

    filter.catch(new HttpException('No such hand', HttpStatus.NOT_FOUND), host);

    expect(reply.send).toHaveBeenCalledWith({
      type: 'about:blank',
      title: 'Not Found',
      status: HttpStatus.NOT_FOUND,
      code: 'ERR_HTTP_404',
      detail: 'No such hand',
    });
  });
});
