/**
 * The `journal_entry` table: the head of each booking. Database layer;
 * written by posting, by the bank stage and when a decision is applied.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * One booking in the books: its date, what caused it and the rule that
 * produced it; its amounts are in its lines. Never changed: a correction is
 * a second entry naming this one. The database checks at commit that an
 * entry has at least two lines and that its debits equal its credits.
 */
@Table({ tableName: 'journal_entry' })
export class JournalEntry extends Model<
  InferAttributes<JournalEntry>,
  InferCreationAttributes<JournalEntry>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare entryDate: string;

  /** The posting rule that produced the entry. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare ruleId: string;

  /**
   * The invoice version the entry books. Exactly one of this and
   * `bankTransactionId` is set.
   */
  @Column({ type: DataType.UUID })
  declare invoiceVersionId: string | null;

  /** The bank transaction the entry books; see `invoiceVersionId`. */
  @Column({ type: DataType.UUID })
  declare bankTransactionId: string | null;

  /**
   * Set on a reversal: the entry it cancels. An entry is reversed at most
   * once.
   */
  @Column({ type: DataType.UUID })
  declare reversesId: string | null;

  /**
   * Names the booking; unique per tenant, so that running a stage again
   * cannot book anything twice.
   */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare idempotencyKey: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
