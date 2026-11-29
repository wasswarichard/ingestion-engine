/**
 * The `run_stage` table: the progress of a load, stage by stage. Database
 * layer; written by the pipeline's stage runner.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';
import type { RunStatus } from './import-run.model.js';

/** The stages a load goes through. */
export type StageName =
  'land' | 'parse' | 'resolve' | 'post' | 'match' | 'decide' | 'report';

/**
 * One stage of one run: where it stands, when it ran and what it counted.
 * A run has each stage at most once.
 */
@Table({ tableName: 'run_stage' })
export class RunStage extends Model<
  InferAttributes<RunStage>,
  InferCreationAttributes<RunStage>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare runId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare stage: StageName;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare status: RunStatus;

  /** Null until the stage starts. */
  @Column({ type: DataType.DATE })
  declare startedAt: CreationOptional<Date | null>;

  /** Null until the stage ends. */
  @Column({ type: DataType.DATE })
  declare finishedAt: CreationOptional<Date | null>;

  /** What the stage did, as named counters; empty until it reports. */
  @Column({ type: DataType.JSONB })
  declare counts: CreationOptional<Record<string, number>>;

  /** Why the stage failed; null when it has not failed. */
  @Column({ type: DataType.TEXT })
  declare error: CreationOptional<string | null>;
}
