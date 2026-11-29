/**
 * The `account` table: the customer's chart of accounts. Database layer;
 * written by the master-data stage.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { AccountType } from '../../core/validate/account.js';
import { idColumn } from './columns.js';

/**
 * One account of the tenant's chart of accounts.
 */
@Table({ tableName: 'account' })
export class Account extends Model<
  InferAttributes<Account>,
  InferCreationAttributes<Account>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  /** A label, never calculated with; unique per tenant. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare number: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare name: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare type: AccountType;

  /** The source row this account was read from. */
  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
