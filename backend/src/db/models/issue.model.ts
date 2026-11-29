/**
 * The `issue` table: what validation found. Database layer; written by the
 * stages that validate rows.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { Severity } from '../../core/validate/issue.js';
import { idColumn } from './columns.js';

/**
 * One finding about one source row. A row has each kind of finding at most
 * once.
 */
@Table({ tableName: 'issue' })
export class Issue extends Model<
  InferAttributes<Issue>,
  InferCreationAttributes<Issue>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  /** The stable name of the kind of finding. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare code: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare severity: Severity;

  /** What is needed to explain the finding; empty when nothing is. */
  @Column({ type: DataType.JSONB })
  declare detail: CreationOptional<Record<string, string>>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
