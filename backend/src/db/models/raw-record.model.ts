import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

export type RawRecordOutcome = 'loaded' | 'duplicate' | 'rejected';

// The database refuses any change to the row, and lets its outcome be
// written once (the foundation migration).
@Table({ tableName: 'raw_record' })
export class RawRecord extends Model<
  InferAttributes<RawRecord>,
  InferCreationAttributes<RawRecord>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare sourceFileId: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare lineNo: number;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare raw: string;

  @Column({ type: DataType.CHAR(64), allowNull: false })
  declare rowHash: string;

  // Split once at landing; null when the row could not be split.
  @Column({ type: DataType.JSONB })
  declare fields: CreationOptional<Record<string, unknown> | null>;

  @Column({ type: DataType.TEXT })
  declare outcome: CreationOptional<RawRecordOutcome | null>;

  @Column({ type: DataType.TEXT })
  declare outcomeReason: CreationOptional<string | null>;

  @Column({ type: DataType.UUID })
  declare duplicateOfId: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
