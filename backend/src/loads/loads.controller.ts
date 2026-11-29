/**
 * The loads over HTTP: what the export holds, how far each load has come,
 * and starting one. Starting only queues; the worker does the loading.
 */
import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { z } from 'zod';
import { isBatchName } from '../core/files/export-files.js';
import { ApiErrors, ForRoles } from '../http/api-docs.js';
import { ApiError } from '../http/errors.js';
import { TenantContext } from '../http/tenant.js';
import { parse } from '../http/validate.js';
import { JOBS_CONFIG, type JobsConfig } from '../jobs/jobs.config.js';
import { LoadsService } from '../jobs/loads.service.js';
import { LoadDto, StartedLoadDto, StartLoadDto } from './loads.dto.js';
import { batchesIn, listLoads } from './loads.read.js';

const startLoadBody = z.object({
  batch: z
    .string('Expected the name of a batch.')
    .refine(isBatchName, 'Expected base, or delta-YYYY-MM-DD.'),
});

/** The loads, for the finance lead. */
@ApiTags('loads')
@Controller('loads')
export class LoadsController {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @Inject(JOBS_CONFIG) private readonly config: JobsConfig,
    private readonly tenant: TenantContext,
    private readonly loads: LoadsService,
  ) {}

  private async batches(): Promise<string[]> {
    const batches = await batchesIn(this.config.exportDir);
    if (batches === null) {
      throw new ApiError('unavailable', 'The export folder cannot be read.');
    }
    return batches;
  }

  /** Every batch of the export with the state of its load. */
  @Get()
  @ForRoles('finance_lead')
  @ApiOperation({
    summary: 'Every batch of the export and how far its load has come',
    description:
      'In the order the batches must be loaded, each with its stages, their counts, and the reason if one failed.',
  })
  @ApiOkResponse({ type: [LoadDto] })
  @ApiErrors('unavailable')
  async list(): Promise<LoadDto[]> {
    const tenantId = await this.tenant.id();
    return listLoads(this.sequelize, tenantId, await this.batches(), (batch) =>
      this.loads.isQueued(tenantId, batch),
    );
  }

  /** Queues the load of one batch. */
  @Post()
  @HttpCode(202)
  @ForRoles('finance_lead')
  @ApiOperation({
    summary: 'Start the load of a batch',
    description:
      'Queues the load and answers at once; the worker does the loading. Starting a batch that is already queued changes nothing. A load that failed can be started again and continues at the stage that failed.',
  })
  @ApiBody({ type: StartLoadDto })
  @ApiAcceptedResponse({ type: StartedLoadDto })
  @ApiErrors('validation_error', 'not_found', 'conflict', 'unavailable')
  async start(@Body() body: unknown): Promise<StartedLoadDto> {
    const { batch } = parse(startLoadBody, body);
    const tenantId = await this.tenant.id();
    if (!(await this.batches()).includes(batch)) {
      throw new ApiError('not_found', 'The export has no such batch.');
    }
    const [load] = await listLoads(this.sequelize, tenantId, [batch], () =>
      Promise.resolve(false),
    );
    if (load.status === 'done') {
      throw new ApiError('conflict', 'This batch is already loaded.');
    }
    const started = await this.loads.start(tenantId, batch);
    return { batch, queued: started.queued };
  }
}
