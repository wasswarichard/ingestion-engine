/**
 * The `import_run` table: evidence of each load. Database layer; written by
 * the pipeline's run bookkeeping.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * Where a run or one of its stages stands. Anything but `done` counts as
 * unfinished.
 */
export type RunStatus = 'pending' | 'running' | 'failed' | 'done';

/**
 * One load of one batch of files for a tenant. A batch is loaded once per
 * tenant, and a tenant has at most one run that is not done.
 */
@Table({ tableName: 'import_run' })
export class ImportRun extends Model<
  InferAttributes<ImportRun>,
  InferCreationAttributes<ImportRun>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  /** Which export this run loads: the base export or a named delta. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare batch: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare status: RunStatus;

  /** Null until the run starts. */
  @Column({ type: DataType.DATE })
  declare startedAt: CreationOptional<Date | null>;

  /** Null until the run ends. */
  @Column({ type: DataType.DATE })
  declare finishedAt: CreationOptional<Date | null>;

  /** Why the run failed; null when it has not failed. */
  @Column({ type: DataType.TEXT })
  declare error: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
