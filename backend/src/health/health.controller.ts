import { Controller, Get } from '@nestjs/common';

export interface HealthResponse {
  status: 'ok';
  service: 'ingestion-engine';
}

// Liveness only: "the API process is up and answering". It says nothing
// about the database or about import runs; those get their own status
// (plan.md, increments B1 and B9).
@Controller('health')
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return { status: 'ok', service: 'ingestion-engine' };
  }
}
