/**
 * The `posting_hold` table: what waits instead of being booked. Database
 * layer; written by posting and the bank stage.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * One reason an invoice version or a bank transaction is not booked yet.
 * Released, not deleted, when the reason no longer applies.
 */
@Table({ tableName: 'posting_hold' })
export class PostingHold extends Model<
  InferAttributes<PostingHold>,
  InferCreationAttributes<PostingHold>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  /**
   * The invoice version that waits. Exactly one of this and
   * `bankTransactionId` is set.
   */
  @Column({ type: DataType.UUID })
  declare invoiceVersionId: string | null;

  /** The bank transaction that waits; see `invoiceVersionId`. */
  @Column({ type: DataType.UUID })
  declare bankTransactionId: string | null;

  /** The stable name of why it waits; one hold per subject and reason. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare reason: string;

  /** What is needed to explain the hold; empty when nothing is. */
  @Column({ type: DataType.JSONB })
  declare detail: CreationOptional<Record<string, string>>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;

  /** Null while the hold is open. */
  @Column({ type: DataType.DATE })
  declare releasedAt: CreationOptional<Date | null>;
}
