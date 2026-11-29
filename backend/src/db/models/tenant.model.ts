/**
 * The `tenant` table. Database layer; every other table refers to it.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * One customer whose books are kept here. Every other row belongs to
 * exactly one tenant.
 */
@Table({ tableName: 'tenant' })
export class Tenant extends Model<
  InferAttributes<Tenant>,
  InferCreationAttributes<Tenant>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  /** The short stable name a tenant is found by; unique. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare slug: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare name: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
