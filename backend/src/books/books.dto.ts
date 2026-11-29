/**
 * What the books endpoints answer: the trial balance and the open items,
 * described field by field for the API documentation.
 */
import { ApiProperty } from '@nestjs/swagger';
import { AGEING_BUCKETS, type AgeingBucket } from '../core/ageing.js';
import type { OpenSide } from '../reports/open-items.js';

/** Cents per age group. */
type Ageing = Record<AgeingBucket, number>;

const CENTS = 'EUR cents.';

/** One account of the chart with everything booked on it. */
export class AccountBalanceDto {
  @ApiProperty({ example: '1200' })
  number!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ['asset', 'liability', 'revenue', 'expense'] })
  type!: string;

  @ApiProperty({ description: `Booked on the debit side. ${CENTS}` })
  debitCents!: number;

  @ApiProperty({ description: `Booked on the credit side. ${CENTS}` })
  creditCents!: number;

  @ApiProperty({
    description: `Debits less credits; negative for a credit balance. ${CENTS}`,
  })
  balanceCents!: number;
}

/** The balances of all accounts and their totals. */
export class TrialBalanceDto {
  @ApiProperty({ type: [AccountBalanceDto] })
  accounts!: AccountBalanceDto[];

  @ApiProperty({ description: `Sum of all debits. ${CENTS}` })
  debitCents!: number;

  @ApiProperty({
    description: `Sum of all credits; equal to the debits. ${CENTS}`,
  })
  creditCents!: number;
}

/** One open amount: of an invoice, or of a partner without an invoice. */
export class OpenItemDto {
  @ApiProperty({
    enum: ['receivable', 'payable'],
    description: 'receivable: they owe us. payable: we owe them.',
  })
  side!: 'receivable' | 'payable';

  @ApiProperty({
    description: 'The partner; for one listed twice, the one that is kept.',
  })
  partnerNo!: string;

  @ApiProperty()
  partnerName!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null for an amount on the partner that names no invoice.',
  })
  invoiceNo!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '2026-05-01' })
  dueDate!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Days from the due date to `asOf`; null without a due date.',
  })
  daysOverdue!: number | null;

  @ApiProperty({ enum: AGEING_BUCKETS })
  bucket!: AgeingBucket;

  @ApiProperty({
    description: `Still open; negative when the partner is in credit. ${CENTS}`,
  })
  openCents!: number;
}

/** The open amounts per age group. */
export class AgeingDto implements Record<AgeingBucket, number> {
  @ApiProperty({ description: CENTS })
  not_due!: number;

  @ApiProperty({ description: CENTS })
  '1_30'!: number;

  @ApiProperty({ description: CENTS })
  '31_60'!: number;

  @ApiProperty({ description: CENTS })
  '61_90'!: number;

  @ApiProperty({ description: CENTS })
  over_90!: number;
}

/** The open amounts of one side, in total and by age. */
export class OpenSideDto {
  @ApiProperty({
    description: `Equal to the balance of the side's account. ${CENTS}`,
  })
  totalCents!: number;

  @ApiProperty({ type: AgeingDto })
  byBucket!: Ageing;

  @ApiProperty({ description: 'How many partners have something open.' })
  partners!: number;

  @ApiProperty({
    description: 'How many open items the side has, whatever `items` holds.',
  })
  count!: number;

  @ApiProperty({
    type: [OpenItemDto],
    description:
      'All of them, or, when a page of one side was asked for, that page; empty for the other side.',
  })
  items!: OpenItemDto[];
}

/** Everything that is open on one day. */
export class OpenItemsDto {
  @ApiProperty({
    example: '2026-11-15',
    description: 'The day the ages are counted to.',
  })
  asOf!: string;

  @ApiProperty({ type: OpenSideDto, description: 'Account 1200.' })
  receivables!: OpenSide;

  @ApiProperty({ type: OpenSideDto, description: 'Account 3300.' })
  payables!: OpenSide;
}
