import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';
import type { RunStatus } from './import-run.model.js';

export type StageName =
  'land' | 'parse' | 'resolve' | 'post' | 'match' | 'decide' | 'report';

// One stage of a run: its status, and what it did.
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

  @Column({ type: DataType.DATE })
  declare startedAt: CreationOptional<Date | null>;

  @Column({ type: DataType.DATE })
  declare finishedAt: CreationOptional<Date | null>;

  @Column({ type: DataType.JSONB })
  declare counts: CreationOptional<Record<string, number>>;

  @Column({ type: DataType.TEXT })
  declare error: CreationOptional<string | null>;
}
