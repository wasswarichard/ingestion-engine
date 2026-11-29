import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

export type MappingSource = 'built_in' | 'decision';

@Table({ tableName: 'account_mapping' })
export class AccountMapping extends Model<
  InferAttributes<AccountMapping>,
  InferCreationAttributes<AccountMapping>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare description: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare accountId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare source: MappingSource;

  // Set exactly when the source is a decision.
  @Column({ type: DataType.UUID })
  declare decisionId: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
