import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

// Never changed: it is part of a booking.
@Table({ tableName: 'payment_match' })
export class PaymentMatch extends Model<
  InferAttributes<PaymentMatch>,
  InferCreationAttributes<PaymentMatch>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare bankTransactionId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare invoiceId: string;

  @Column({ type: DataType.BIGINT, allowNull: false })
  declare amountCents: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare ruleId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
