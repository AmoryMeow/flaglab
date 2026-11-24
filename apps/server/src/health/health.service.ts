import { Injectable } from '@nestjs/common';

export type Readiness = { ready: boolean };

@Injectable()
export class HealthService {
  readiness(): Readiness {
    return { ready: true };
  }
}
