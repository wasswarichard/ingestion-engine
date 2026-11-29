/**
 * What the lineage endpoints answer: the path from a booking back to the
 * line of the file it was read from.
 */
import { ApiProperty } from '@nestjs/swagger';
import type { Source } from '../reports/lineage.js';

/** A place in the export. */
export class SourceDto {
  @ApiProperty({ example: 'invoices.csv' })
  file!: string;

  @ApiProperty({ description: 'The line of the file, counted from 1.' })
  line!: number;
}

/** One line of a booking. */
export class TracedLineDto {
  @ApiProperty({ example: '1200' })
  account!: string;

  @ApiProperty({ enum: ['debit', 'credit'] })
  side!: 'debit' | 'credit';

  @ApiProperty({ description: 'EUR cents.' })
  cents!: number;
}

/** One booking in the journal. */
export class TracedEntryDto {
  @ApiProperty({ example: '2026-03-17' })
  entryDate!: string;

  @ApiProperty({
    example: 'OUT-19',
    description: 'The posting rule that made it.',
  })
  rule!: string;

  @ApiProperty({
    description: 'False for a reversal, and for an entry that was reversed.',
  })
  stands!: boolean;

  @ApiProperty({ type: [TracedLineDto] })
  lines!: TracedLineDto[];
}

/** One version of an invoice with where it was read and how it was booked. */
export class TracedVersionDto {
  @ApiProperty()
  versionNo!: number;

  @ApiProperty({ enum: ['open', 'corrected'] })
  sourceStatus!: string;

  @ApiProperty({ example: 'EUR' })
  currency!: string;

  @ApiProperty({ description: "Cents of the invoice's own currency." })
  grossCents!: number;

  @ApiProperty({ type: SourceDto })
  source!: Source;

  @ApiProperty({ type: [TracedEntryDto] })
  entries!: TracedEntryDto[];
}

/** One bank transaction matched to the invoice. */
export class TracedPaymentDto {
  @ApiProperty()
  txId!: string;

  @ApiProperty({ example: '2026-04-01' })
  bookingDate!: string;

  @ApiProperty({
    description: "The share that pays this invoice, in the invoice's currency.",
  })
  cents!: number;

  @ApiProperty({ example: 'M-EXACT', description: 'The matching rule.' })
  rule!: string;

  @ApiProperty({ type: SourceDto })
  source!: Source;
}

/** One invoice from the export to the books and to the bank. */
export class InvoiceTraceDto {
  @ApiProperty()
  invoiceNo!: string;

  @ApiProperty()
  partnerNo!: string;

  @ApiProperty({
    type: [TracedVersionDto],
    description: 'Oldest first; the last is the current one.',
  })
  versions!: TracedVersionDto[];

  @ApiProperty({ type: [TracedPaymentDto] })
  payments!: TracedPaymentDto[];

  @ApiProperty({
    type: [String],
    description: 'Why the current version is not booked, when it is not.',
  })
  waitingFor!: string[];
}

/** One line on an account with what caused it. */
export class AccountLineDto {
  @ApiProperty({ example: '2026-03-17' })
  entryDate!: string;

  @ApiProperty({ example: 'OUT-19' })
  rule!: string;

  @ApiProperty({ description: 'EUR cents.' })
  debitCents!: number;

  @ApiProperty({ description: 'EUR cents.' })
  creditCents!: number;

  @ApiProperty({
    description: "The invoice number or the bank transaction's id.",
  })
  subject!: string;

  @ApiProperty({ enum: ['invoice', 'bank_transaction'] })
  subjectKind!: 'invoice' | 'bank_transaction';

  @ApiProperty({ type: SourceDto })
  source!: Source;
}

/** The lines of one account, a page at a time. */
export class AccountTraceDto {
  @ApiProperty({ example: '1200' })
  account!: string;

  @ApiProperty({ description: 'All lines on the account, not only this page.' })
  total!: number;

  @ApiProperty({ type: [AccountLineDto] })
  lines!: AccountLineDto[];
}
