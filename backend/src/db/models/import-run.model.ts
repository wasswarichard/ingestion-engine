import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

export type RunStatus = 'pending' | 'running' | 'failed' | 'done';

// One load of one batch of files.
@Table({ tableName: 'import_run' })
export class ImportRun extends Model<
  InferAttributes<ImportRun>,
  InferCreationAttributes<ImportRun>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare batch: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare status: RunStatus;

  @Column({ type: DataType.DATE })
  declare startedAt: CreationOptional<Date | null>;

  @Column({ type: DataType.DATE })
  declare finishedAt: CreationOptional<Date | null>;

  @Column({ type: DataType.TEXT })
  declare error: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
