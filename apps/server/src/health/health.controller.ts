import { Controller, Get } from '@nestjs/common';
import { HealthService, type Readiness } from '#src/health/health.service.js';

type Liveness = { status: 'ok' };

@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('healthz')
  liveness(): Liveness {
    return { status: 'ok' };
  }

  @Get('readyz')
  readiness(): Readiness {
    return this.health.readiness();
  }
}
