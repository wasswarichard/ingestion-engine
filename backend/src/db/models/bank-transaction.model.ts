/**
 * The `bank_transaction` table: the bank statement as exported. Database
 * layer; written by the bank stage.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * One movement on the tenant's bank account, as the bank statement gives
 * it.
 */
@Table({ tableName: 'bank_transaction' })
export class BankTransaction extends Model<
  InferAttributes<BankTransaction>,
  InferCreationAttributes<BankTransaction>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  /** The transaction's id in the bank statement; unique per tenant. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare txId: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare bookingDate: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare valueDate: string;

  /**
   * Above zero: money received. Below zero: money paid. Never zero. In
   * cents of `currency`. BIGINT: read back as text.
   */
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare amountCents: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare currency: string;

  @Column({ type: DataType.TEXT })
  declare counterpartyName: string | null;

  @Column({ type: DataType.TEXT })
  declare counterpartyIban: string | null;

  /** The payment reference as exported; null when the statement has none. */
  @Column({ type: DataType.TEXT })
  declare reference: string | null;

  /** The source row this transaction was read from. */
  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
