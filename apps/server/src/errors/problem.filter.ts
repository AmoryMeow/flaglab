import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import {
  fieldErrors,
  type Problem,
  ProblemException,
  problemOf,
  RequestValidationException,
} from '#src/errors/problem.js';

@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {
    logger.setContext(ProblemFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    if (response.headersSent) {
      response.end();
      return;
    }

    const requestId = typeof request.id === 'string' ? request.id : '';

    const problem = this.toProblem(exception, requestId);
    response.status(problem.status).type('application/problem+json').json(problem);
  }

  private toProblem(exception: unknown, requestId: string): Problem {
    if (exception instanceof RequestValidationException) {
      return problemOf(400, 'VALIDATION_FAILED', requestId, {
        errors: fieldErrors(exception.zodError),
      });
    }

    if (exception instanceof ProblemException) {
      return problemOf(
        exception.status,
        exception.code,
        requestId,
        exception.detail === undefined ? {} : { detail: exception.detail },
        exception.members,
      );
    }

    if (exception instanceof NotFoundException) {
      return problemOf(404, 'NOT_FOUND', requestId);
    }

    if (exception instanceof HttpException) {
      return problemOf(exception.getStatus(), 'HTTP_ERROR', requestId);
    }

    this.logger.error({ err: exception }, 'Unexpected error');
    return problemOf(500, 'INTERNAL_ERROR', requestId);
  }
}
