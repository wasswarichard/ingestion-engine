import { Controller, Get } from '@nestjs/common';

export interface HealthResponse {
  status: 'ok';
  service: 'ingestion-engine';
}

// Liveness only. It says nothing about the database or about import runs.
@Controller('health')
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return { status: 'ok', service: 'ingestion-engine' };
  }
}
