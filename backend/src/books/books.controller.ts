/**
 * The books over HTTP: the trial balance and the open items. Thin: it
 * checks the input and calls the reports.
 */
import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { z } from 'zod';
import type { IsoDate } from '../core/parse/date.js';
import { ApiErrors, ForRoles } from '../http/api-docs.js';
import { READERS } from '../http/roles.js';
import { TenantContext } from '../http/tenant.js';
import { parse } from '../http/validate.js';
import { openItems, pageOf } from '../reports/open-items.js';
import { trialBalance } from '../reports/trial-balance.js';
import { OpenItemsDto, TrialBalanceDto } from './books.dto.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar day as `YYYY-MM-DD` that exists. */
export const isoDay = z
  .string()
  .regex(DAY, 'Expected a day as YYYY-MM-DD.')
  .refine(
    // Text of another shape is already reported by the line above; only
    // a well-formed day can fail to exist (30 February).
    (text) =>
      !DAY.test(text) ||
      new Date(`${text}T00:00:00Z`).toISOString().startsWith(text),
    'There is no such day.',
  );

/** The most open items one page can hold. */
export const MAX_OPEN_ITEMS_PAGE = 100;
const DEFAULT_OPEN_ITEMS_PAGE = 25;

const openItemsQuery = z.object({
  asOf: isoDay.optional(),
  side: z
    .enum(['receivable', 'payable'], 'Expected receivable or payable.')
    .optional(),
  limit: z.coerce
    .number('Expected a whole number.')
    .int('Expected a whole number.')
    .min(1, 'At least 1.')
    .max(MAX_OPEN_ITEMS_PAGE, `At most ${MAX_OPEN_ITEMS_PAGE}.`)
    .optional(),
  offset: z.coerce
    .number('Expected a whole number.')
    .int('Expected a whole number.')
    .min(0, 'Not below 0.')
    .optional(),
});

/** What stands in the books, for both roles. */
@ApiTags('books')
@Controller('books')
export class BooksController {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly tenant: TenantContext,
  ) {}

  /** The balance of every account of the chart. */
  @Get('trial-balance')
  @ForRoles(...READERS)
  @ApiOperation({
    summary: 'The balance of every account',
    description:
      'Every account of the chart with its debits, credits and balance, also the ones nothing is booked on.',
  })
  @ApiOkResponse({ type: TrialBalanceDto })
  async trialBalance(): Promise<TrialBalanceDto> {
    return trialBalance(this.sequelize, await this.tenant.id());
  }

  /** Who owes the company, and whom it owes. */
  @Get('open-items')
  @ForRoles(...READERS)
  @ApiOperation({
    summary: 'Who owes us, and whom we owe',
    description:
      'Every open amount per partner and invoice, with its age. The totals are the balances of accounts 1200 and 3300. With `side`, the items are one page of that side; totals, ages and counts stay those of everything.',
  })
  @ApiQuery({
    name: 'side',
    required: false,
    enum: ['receivable', 'payable'],
    description: 'Ask for one page of the items of this side.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    example: 25,
    description: 'Items per page, with `side`. At most 100.',
  })
  @ApiQuery({ name: 'offset', required: false, example: 0 })
  @ApiQuery({
    name: 'asOf',
    required: false,
    example: '2026-11-15',
    description:
      'The day ages are counted to. Without it: the day of the last bank transaction.',
  })
  @ApiOkResponse({ type: OpenItemsDto })
  @ApiErrors('validation_error')
  async openItems(@Query() query: unknown): Promise<OpenItemsDto> {
    const { asOf, side, limit, offset } = parse(openItemsQuery, query);
    const report = await openItems(
      this.sequelize,
      await this.tenant.id(),
      asOf as IsoDate | undefined,
    );
    return side === undefined
      ? report
      : pageOf(report, {
          side,
          limit: limit ?? DEFAULT_OPEN_ITEMS_PAGE,
          offset: offset ?? 0,
        });
  }
}
