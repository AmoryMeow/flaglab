import { createZodValidationPipe } from 'nestjs-zod';
import { ZodError } from 'zod';
import { RequestValidationException } from '#src/errors/problem.js';

export const RequestValidationPipe = createZodValidationPipe({
  createValidationException: (error) => {
    if (error instanceof ZodError) {
      return new RequestValidationException(error);
    }
    throw error;
  },
});
