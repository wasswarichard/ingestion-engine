/** What the decisions endpoints take and answer. */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { DecisionDetail } from './read.js';

const KINDS = [
  'expense_account',
  'one_cent',
  'fx_difference_account',
  'unassigned_payment',
  'overpayments',
  'reduced_after_payment',
  'partner_merge',
  'partner_country',
];

const FREE_FORM = { type: 'object', additionalProperties: true } as const;

/** An object whose fields depend on the kind of decision. */
type Fields = Record<string, unknown>;

/** One question as the queue shows it. */
export class DecisionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: KINDS })
  kind!: string;

  @ApiProperty({
    example: 'one_cent_difference',
    description: 'What it is about, as a fact from the data.',
  })
  subjectKey!: string;

  @ApiProperty({ enum: ['open', 'decided'] })
  status!: 'open' | 'decided';

  @ApiProperty({
    ...FREE_FORM,
    description: 'The evidence shown with the question; depends on the kind.',
    example: { invoices: 24, totalCents: 24 },
  })
  subject!: Fields;

  @ApiProperty({
    ...FREE_FORM,
    nullable: true,
    description: 'What the system would choose; null when it has no basis.',
    example: { treatment: 'add_to_net' },
  })
  proposal!: Fields | null;

  @ApiProperty({
    ...FREE_FORM,
    nullable: true,
    description: 'The current answer; null while open.',
  })
  choice!: Fields | null;

  @ApiProperty({ type: String, nullable: true, example: 'finance_lead' })
  decidedBy!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  decidedAt!: Date | null;
}

/** One page of the queue of questions. */
export class DecisionListDto {
  @ApiProperty({ description: 'All questions that fit the filter.' })
  total!: number;

  @ApiProperty({ description: 'Questions still open, whatever the filter.' })
  open!: number;

  @ApiProperty({ type: [DecisionDto], description: 'This page of them.' })
  items!: DecisionDto[];
}

/** One answer that was given. */
export class DecisionAnswerDto {
  @ApiProperty({ description: '1 for the first answer, counting up.' })
  answerNo!: number;

  @ApiProperty(FREE_FORM)
  choice!: Fields;

  @ApiProperty()
  decidedBy!: string;

  // A Date in the code, text once it is sent.
  @ApiProperty({ type: String, format: 'date-time' })
  decidedAt!: Date | string;
}

/** An account an answer can name. */
export class AccountOptionDto {
  @ApiProperty({ example: '6300' })
  number!: string;

  @ApiProperty()
  name!: string;
}

/** A partner an answer can name. */
export class PartnerOptionDto {
  @ApiProperty({ example: 'K00001' })
  partnerNo!: string;

  @ApiProperty()
  name!: string;
}

/** What an answer can name, for the kinds that name something. */
export class DecisionOptionsDto {
  @ApiPropertyOptional({
    type: [AccountOptionDto],
    description: 'Expense accounts, for the kinds answered by an account.',
  })
  accounts?: AccountOptionDto[];

  @ApiPropertyOptional({
    type: [PartnerOptionDto],
    description: 'The partners, for a payment that names no invoice.',
  })
  partners?: PartnerOptionDto[];
}

/** One question with its history and the possible answers. */
export class DecisionDetailDto extends DecisionDto {
  @ApiProperty({
    type: [DecisionAnswerDto],
    description: 'Every answer given, oldest first; the last is current.',
  })
  answers!: DecisionAnswerDto[];

  @ApiProperty({ type: DecisionOptionsDto })
  options!: DecisionDetail['options'];
}

/** The body of a preview or an answer. */
export class ChoiceDto {
  @ApiProperty({
    ...FREE_FORM,
    description:
      'The answer. Its fields depend on the kind: `{account}` for an expense or exchange-rate account, `{treatment}` for the cent, overpayments and reduced invoices, `{partnerNo}` for a payment, `{keep}` (a partner number or null) for a partner listed twice, `{country}` for a missing country.',
    example: { account: '6300' },
  })
  choice!: Fields;
}

/** The balance of one account before and after a decision. */
export class AccountChangeDto {
  @ApiProperty({ example: '6300' })
  account!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'Debits less credits before. EUR cents.' })
  before!: number;

  @ApiProperty({ description: 'Debits less credits after. EUR cents.' })
  after!: number;
}

/** What a decision does to the books. */
export class DecisionEffectDto {
  @ApiProperty()
  invoicesBooked!: number;

  @ApiProperty({ description: 'Bookings reversed because the answer changed.' })
  invoicesReversed!: number;

  @ApiProperty()
  paymentsBooked!: number;

  @ApiProperty({ description: 'Bookings reversed because the answer changed.' })
  paymentsReversed!: number;

  @ApiProperty({
    type: [AccountChangeDto],
    description: 'Only the accounts whose balance changes.',
  })
  accounts!: AccountChangeDto[];
}
