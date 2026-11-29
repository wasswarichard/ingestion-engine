/**
 * The readiness endpoint: whether the application can do its work right
 * now, which needs the database and the queue. Liveness (`/health`) only
 * says that the process answers.
 */
import { Controller, Get } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectConnection } from '@nestjs/sequelize';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import type { Queue } from 'bullmq';
import type { Sequelize } from 'sequelize-typescript';
import { ApiErrors } from '../http/api-docs.js';
import { ApiError } from '../http/errors.js';
import { LOAD_QUEUE } from '../jobs/load.job.js';

/** What `GET /api/ready` answers when everything can be reached. */
export class ReadyResponse {
  @ApiProperty({ enum: ['ready'] })
  status!: 'ready';

  @ApiProperty({ enum: ['up'], description: 'PostgreSQL answered a query.' })
  database!: 'up';

  @ApiProperty({ enum: ['up'], description: 'Redis answered a command.' })
  queue!: 'up';
}

/** How long a dependency may take to answer before it counts as down. */
export const READY_TIMEOUT_MS = 2_000;

/**
 * Asks a dependency something.
 *
 * @returns False when it fails or takes longer than `timeoutMs`.
 */
export async function answers(
  work: () => Promise<unknown>,
  timeoutMs = READY_TIMEOUT_MS,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([
      work().then(
        () => true,
        () => false,
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Says what cannot be reached, in a sentence.
 *
 * @returns Null when everything answered.
 */
export function notReachable(up: {
  database: boolean;
  queue: boolean;
}): string | null {
  const down = [
    ...(up.database ? [] : ['the database']),
    ...(up.queue ? [] : ['the queue']),
  ];
  return down.length === 0
    ? null
    : `Not ready: ${down.join(' and ')} cannot be reached.`;
}

/** Open to everyone: an orchestrator asks it without a role. */
@ApiTags('health')
@Controller('ready')
export class ReadyController {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @InjectQueue(LOAD_QUEUE) private readonly queue: Queue,
  ) {}

  /** Answers whether the database and the queue can be reached. */
  @Get()
  @ApiOperation({
    summary: 'Can the application do its work?',
    description:
      'Asks the database and the queue. 503 names what cannot be reached.',
  })
  @ApiOkResponse({ type: ReadyResponse })
  @ApiErrors('unavailable')
  async ready(): Promise<ReadyResponse> {
    const [database, queue] = await Promise.all([
      answers(() => this.sequelize.query('SELECT 1')),
      // Any command will do: this one reads four counters.
      answers(() => this.queue.getJobCounts('waiting')),
    ]);
    const down = notReachable({ database, queue });
    if (down !== null) {
      throw new ApiError('unavailable', down);
    }
    return { status: 'ready', database: 'up', queue: 'up' };
  }
}
