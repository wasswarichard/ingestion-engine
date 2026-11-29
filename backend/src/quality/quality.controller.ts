/** The quality summary over HTTP. Thin: it calls the report. */
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { ForRoles } from '../http/api-docs.js';
import { TenantContext } from '../http/tenant.js';
import { quality } from '../reports/quality.js';
import { QualityDto } from './quality.dto.js';

/** How good the result is, for the finance lead. */
@ApiTags('quality')
@Controller('quality')
export class QualityController {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly tenant: TenantContext,
  ) {}

  /** What was loaded, what was not, what was booked and what waits. */
  @Get()
  @ForRoles('finance_lead')
  @ApiOperation({
    summary: 'What loaded, what did not, what waits',
    description:
      'Per file what loaded, repeated or was rejected; findings; invoices and bank transactions booked by rule and waiting by reason. Counts only.',
  })
  @ApiOkResponse({ type: QualityDto })
  async quality(): Promise<QualityDto> {
    return quality(this.sequelize, await this.tenant.id());
  }
}
