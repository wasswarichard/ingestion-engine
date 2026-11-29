import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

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

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare lineNo: number;

  @Column({ type: DataType.UUID, allowNull: false })
  declare accountId: string;

  // BIGINT: read back as text.
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare debitCents: string;

  @Column({ type: DataType.BIGINT, allowNull: false })
  declare creditCents: string;

  @Column({ type: DataType.TEXT })
  declare originalCurrency: string | null;

  @Column({ type: DataType.BIGINT })
  declare originalCents: string | null;

  @Column({ type: DataType.INTEGER, field: 'fx_rate_e4' })
  declare fxRateE4: number | null;

  @Column({ type: DataType.DATEONLY })
  declare fxRateDate: string | null;

  @Column({ type: DataType.UUID })
  declare partnerId: string | null;

  @Column({ type: DataType.UUID })
  declare invoiceId: string | null;
}
