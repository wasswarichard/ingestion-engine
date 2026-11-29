/**
 * The `payment_match` table: which payment paid which invoice. Database
 * layer; written by the bank stage together with the booking.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * One bank transaction assigned to one invoice. Never changed: it is part
 * of a booking. A transaction is matched to the same invoice at most once.
 */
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

  /**
   * The share of the transaction that pays this invoice, above zero: one
   * transaction can pay two invoices. BIGINT: read back as text.
   */
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare amountCents: string;

  /** The matching rule that assigned the payment. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare ruleId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
