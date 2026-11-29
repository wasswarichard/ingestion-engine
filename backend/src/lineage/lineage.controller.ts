/**
 * Where a number came from, over HTTP. Thin: it checks the input and calls
 * the lineage report.
 */
import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { z } from 'zod';
import { ApiErrors, ForRoles } from '../http/api-docs.js';
import { ApiError } from '../http/errors.js';
import { READERS } from '../http/roles.js';
import { TenantContext } from '../http/tenant.js';
import { parse } from '../http/validate.js';
import { MAX_PAGE, traceAccount, traceInvoice } from '../reports/lineage.js';
import { AccountTraceDto, InvoiceTraceDto } from './lineage.dto.js';

const invoiceParams = z.object({
  invoiceNo: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,40}$/, 'Expected an invoice number.'),
});

const accountParams = z.object({
  number: z.string().regex(/^\d{3,8}$/, 'Expected an account number.'),
});

const pageQuery = z.object({
  limit: z.coerce
    .number('Expected a whole number.')
    .int('Expected a whole number.')
    .min(1, 'At least 1.')
    .max(MAX_PAGE, `At most ${MAX_PAGE}.`)
    .optional(),
  offset: z.coerce
    .number('Expected a whole number.')
    .int('Expected a whole number.')
    .min(0, 'Not below 0.')
    .optional(),
});

/** The path from a booking to the export, for both roles. */
@ApiTags('lineage')
@Controller('lineage')
export class LineageController {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly tenant: TenantContext,
  ) {}

  /** One invoice from its rows in the export to its bookings and payments. */
  @Get('invoices/:invoiceNo')
  @ForRoles(...READERS)
  @ApiOperation({
    summary: 'One invoice, from the file to the books and the bank',
    description:
      'Every version of the invoice with the file and line it was read from, each booking with its lines, and the payments matched to it.',
  })
  @ApiParam({ name: 'invoiceNo', example: 'RE-2026-00001' })
  @ApiOkResponse({ type: InvoiceTraceDto })
  @ApiErrors('validation_error', 'not_found')
  async invoice(@Param() params: unknown): Promise<InvoiceTraceDto> {
    const { invoiceNo } = parse(invoiceParams, params);
    const trace = await traceInvoice(
      this.sequelize,
      await this.tenant.id(),
      invoiceNo,
    );
    if (trace === null) {
      throw new ApiError('not_found', 'There is no invoice of that number.');
    }
    return trace;
  }

  /** The lines of one account, each with what caused it and where it was read. */
  @Get('accounts/:number')
  @ForRoles(...READERS)
  @ApiOperation({
    summary: 'The lines of one account, each back to its file and line',
    description:
      'A page of the lines booked on the account, by date, each with the invoice or bank transaction that caused it.',
  })
  @ApiParam({ name: 'number', example: '1200' })
  @ApiQuery({ name: 'limit', required: false, example: 50 })
  @ApiQuery({ name: 'offset', required: false, example: 0 })
  @ApiOkResponse({ type: AccountTraceDto })
  @ApiErrors('validation_error', 'not_found')
  async account(
    @Param() params: unknown,
    @Query() query: unknown,
  ): Promise<AccountTraceDto> {
    const { number } = parse(accountParams, params);
    const page = parse(pageQuery, query);
    const trace = await traceAccount(
      this.sequelize,
      await this.tenant.id(),
      number,
      page,
    );
    if (trace === null) {
      throw new ApiError('not_found', 'The chart has no such account.');
    }
    return trace;
  }
}
