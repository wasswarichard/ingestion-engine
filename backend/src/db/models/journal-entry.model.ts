import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

// Never changed: a correction is a second entry naming this one.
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

  @Column({ type: DataType.TEXT, allowNull: false })
  declare ruleId: string;

  // Exactly one of the two is set: what the row is about.
  @Column({ type: DataType.UUID })
  declare invoiceVersionId: string | null;

  @Column({ type: DataType.UUID })
  declare bankTransactionId: string | null;

  @Column({ type: DataType.UUID })
  declare reversesId: string | null;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare idempotencyKey: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
