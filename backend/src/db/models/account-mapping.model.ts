/**
 * The `account_mapping` table: which expense account a supplier invoice is
 * booked on. Database layer; written by posting from the built-in list and
 * when a decision is applied.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/** Where a mapping came from: the built-in list or a decision. */
export type MappingSource = 'built_in' | 'decision';

/**
 * One rule that books supplier invoices with a given description on a given
 * account. A tenant has one mapping per description.
 */
@Table({ tableName: 'account_mapping' })
export class AccountMapping extends Model<
  InferAttributes<AccountMapping>,
  InferCreationAttributes<AccountMapping>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  /** The invoice description the mapping applies to. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare description: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare accountId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare source: MappingSource;

  /**
   * The decision the mapping came from; set exactly when the source is a
   * decision.
   */
  @Column({ type: DataType.UUID })
  declare decisionId: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
