/**
 * The `journal_line` table: the debit and credit lines of each booking.
 * Database layer; written together with the entry it belongs to.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * One debit or one credit on one account, as part of a journal entry. Never
 * changed. Open items are not stored: an invoice's open amount is the sum
 * of the lines that carry it.
 */
@Table({ tableName: 'journal_line' })
export class JournalLine extends Model<
  InferAttributes<JournalLine>,
  InferCreationAttributes<JournalLine>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare entryId: string;

  /** Position within the entry, starting at 1. */
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare lineNo: number;

  @Column({ type: DataType.UUID, allowNull: false })
  declare accountId: string;

  /**
   * EUR cents, never negative. Exactly one of debit and credit is above
   * zero. BIGINT: read back as text.
   */
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare debitCents: string;

  /** EUR cents, never negative; see `debitCents`. */
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare creditCents: string;

  /**
   * The currency of the source amount, for a line converted to EUR. The
   * four foreign-currency fields are set together or all null.
   */
  @Column({ type: DataType.TEXT })
  declare originalCurrency: string | null;

  /** The amount before conversion, in cents of the original currency. */
  @Column({ type: DataType.BIGINT })
  declare originalCents: string | null;

  /** The rate used: units of the currency per 1 EUR, in ten-thousandths. */
  @Column({ type: DataType.INTEGER, field: 'fx_rate_e4' })
  declare fxRateE4: number | null;

  /** The day whose rate was used. */
  @Column({ type: DataType.DATEONLY })
  declare fxRateDate: string | null;

  /**
   * Whose open item the line belongs to; null when the line is not an
   * open item.
   */
  @Column({ type: DataType.UUID })
  declare partnerId: string | null;

  /**
   * The invoice the open item belongs to. Null with a partner set: an
   * amount not assigned to an invoice.
   */
  @Column({ type: DataType.UUID })
  declare invoiceId: string | null;
}
