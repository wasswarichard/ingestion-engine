/**
 * What the quality endpoint answers: how complete and how certain the
 * books are, as counts.
 */
import { ApiProperty } from '@nestjs/swagger';
import type { Quality } from '../reports/quality.js';

/** One file of the export and what became of its rows. */
export class FileQualityDto {
  @ApiProperty({ example: 'base' })
  batch!: string;

  @ApiProperty({ example: 'invoices.csv' })
  name!: string;

  @ApiProperty({ description: 'SHA-256 of the file as it was read.' })
  sha256!: string;

  @ApiProperty()
  rows!: number;

  @ApiProperty()
  loaded!: number;

  @ApiProperty({ description: 'Rows that repeat one already loaded.' })
  duplicates!: number;

  @ApiProperty()
  rejected!: number;
}

/** A count under a name: a reason, a rule. */
export class TallyDto {
  @ApiProperty({ example: 'no_account_mapping' })
  name!: string;

  @ApiProperty()
  count!: number;
}

/** Findings about rows of one kind. */
export class FindingCountDto {
  @ApiProperty({ enum: ['info', 'warning', 'error'] })
  severity!: string;

  @ApiProperty({ example: 'overpayment' })
  code!: string;

  @ApiProperty()
  count!: number;
}

/** An amount of the statement in one currency. */
export class CurrencyTotalDto {
  @ApiProperty({ example: 'EUR' })
  currency!: string;

  @ApiProperty({
    description: 'Cents of that currency, signed as on the statement.',
  })
  cents!: number;

  @ApiProperty()
  transactions!: number;
}

/** The invoices, booked and waiting. */
export class InvoiceQualityDto {
  @ApiProperty({ description: 'Distinct invoice numbers.' })
  invoices!: number;

  @ApiProperty()
  versions!: number;

  @ApiProperty({ description: 'Versions that replace an earlier one.' })
  corrections!: number;

  @ApiProperty()
  booked!: number;

  @ApiProperty({ type: [TallyDto], description: 'Waiting, by reason.' })
  waiting!: TallyDto[];

  @ApiProperty({ type: [TallyDto], description: 'Booked, by posting rule.' })
  byRule!: TallyDto[];
}

/** The bank statement, booked and waiting. */
export class BankQualityDto {
  @ApiProperty()
  transactions!: number;

  @ApiProperty()
  booked!: number;

  @ApiProperty({ type: [TallyDto], description: 'Waiting, by reason.' })
  waiting!: TallyDto[];

  @ApiProperty({ type: [TallyDto], description: 'Booked, by posting rule.' })
  byRule!: TallyDto[];

  @ApiProperty({ type: [TallyDto], description: 'Matched, by matching rule.' })
  matchedBy!: TallyDto[];

  @ApiProperty({ type: [CurrencyTotalDto] })
  bookedTotals!: CurrencyTotalDto[];

  @ApiProperty({ type: [CurrencyTotalDto] })
  waitingTotals!: CurrencyTotalDto[];
}

/** Questions for the finance lead of one kind. */
export class DecisionCountDto {
  @ApiProperty({ example: 'expense_account' })
  kind!: string;

  @ApiProperty()
  open!: number;

  @ApiProperty()
  decided!: number;
}

/** How many journal lines lead back to a line of a file. */
export class LineageCoverageDto {
  @ApiProperty()
  lines!: number;

  @ApiProperty()
  traced!: number;
}

/** The counts that say how good the result is. */
export class QualityDto {
  @ApiProperty({ type: [FileQualityDto] })
  files!: FileQualityDto[];

  @ApiProperty({ type: [FindingCountDto] })
  findings!: FindingCountDto[];

  @ApiProperty({ type: InvoiceQualityDto })
  invoices!: Quality['invoices'];

  @ApiProperty({ type: BankQualityDto })
  bank!: Quality['bank'];

  @ApiProperty({ type: [DecisionCountDto] })
  decisions!: DecisionCountDto[];

  @ApiProperty({ type: LineageCoverageDto })
  lineage!: Quality['lineage'];
}
