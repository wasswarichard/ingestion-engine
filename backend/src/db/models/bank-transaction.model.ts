import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

@Table({ tableName: 'bank_transaction' })
export class BankTransaction extends Model<
  InferAttributes<BankTransaction>,
  InferCreationAttributes<BankTransaction>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare txId: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare bookingDate: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare valueDate: string;

  // Signed. BIGINT: read back as text.
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare amountCents: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare currency: string;

  @Column({ type: DataType.TEXT })
  declare counterpartyName: string | null;

  @Column({ type: DataType.TEXT })
  declare counterpartyIban: string | null;

  @Column({ type: DataType.TEXT })
  declare reference: string | null;

  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
