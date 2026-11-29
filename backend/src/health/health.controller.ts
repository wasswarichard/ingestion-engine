/**
 * The liveness endpoint: tells a caller that the API process answers.
 * The first route of the HTTP API, and the pattern for the others: a thin
 * controller, a response class, and Swagger decorators on both.
 */
import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';

/** What `GET /api/health` answers. */
export class HealthResponse {
  @ApiProperty({
    description: 'Always "ok": the process is running and answers.',
    enum: ['ok'],
  })
  status!: 'ok';

  @ApiProperty({
    description: 'The name of the service that answered.',
    enum: ['ingestion-engine'],
  })
  service!: 'ingestion-engine';
}

/**
 * Liveness only. It says nothing about the database, the queue or about
 * import runs.
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  /** Answers that the API process is running. */
  @Get()
  @ApiOperation({
    summary: 'Is the API running?',
    description:
      'Liveness only: it does not check the database, the queue or any load.',
  })
  @ApiOkResponse({ type: HealthResponse })
  getHealth(): HealthResponse {
    return { status: 'ok', service: 'ingestion-engine' };
  }
}
