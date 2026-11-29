import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { Severity } from '../../core/validate/issue.js';
import { idColumn } from './columns.js';

// A finding about one source row.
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

  @Column({ type: DataType.TEXT, allowNull: false })
  declare code: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare severity: Severity;

  @Column({ type: DataType.JSONB })
  declare detail: CreationOptional<Record<string, string>>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
