import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { AccountType } from '../../core/validate/account.js';
import { idColumn } from './columns.js';

// One account of the customer's chart.
@Table({ tableName: 'account' })
export class Account extends Model<
  InferAttributes<Account>,
  InferCreationAttributes<Account>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare number: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare name: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare type: AccountType;

  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
