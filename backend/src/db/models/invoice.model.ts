import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { InvoiceDirection } from '../../core/validate/invoice.js';
import { idColumn } from './columns.js';

@Table({ tableName: 'invoice' })
export class Invoice extends Model<
  InferAttributes<Invoice>,
  InferCreationAttributes<Invoice>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare invoiceNo: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare direction: InvoiceDirection;

  @Column({ type: DataType.UUID, allowNull: false })
  declare partnerId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
