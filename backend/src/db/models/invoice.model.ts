/**
 * The `invoice` table: an invoice as an identity. Database layer; written
 * by the invoice stage. What the invoice says is in its versions.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { InvoiceDirection } from '../../core/validate/invoice.js';
import { idColumn } from './columns.js';

/**
 * One invoice or credit note, identified by its number: who it is with and
 * in which direction. Its dates and amounts are in its versions.
 */
@Table({ tableName: 'invoice' })
export class Invoice extends Model<
  InferAttributes<Invoice>,
  InferCreationAttributes<Invoice>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  /** The invoice number in the export; unique per tenant. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare invoiceNo: string;

  /** `outgoing`: issued to a customer. `incoming`: received from a supplier. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare direction: InvoiceDirection;

  @Column({ type: DataType.UUID, allowNull: false })
  declare partnerId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
