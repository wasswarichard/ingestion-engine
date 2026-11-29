import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { InvoiceKind, SourceStatus } from '../../core/validate/invoice.js';
import { idColumn } from './columns.js';

// One state of an invoice as an export delivered it. Never changed: the
// database refuses any update (migration 004).
@Table({ tableName: 'invoice_version' })
export class InvoiceVersion extends Model<
  InferAttributes<InvoiceVersion>,
  InferCreationAttributes<InvoiceVersion>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare invoiceId: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare versionNo: number;

  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  @Column({ type: DataType.CHAR(64), allowNull: false })
  declare contentHash: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare invoiceDate: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare dueDate: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare currency: string;

  // Cents in the invoice's currency. BIGINT: read back as text.
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare netCents: string;

  @Column({ type: DataType.BIGINT, allowNull: false })
  declare vatCents: string;

  @Column({ type: DataType.BIGINT, allowNull: false })
  declare grossCents: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare vatRate: number;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare kind: InvoiceKind;

  @Column({ type: DataType.TEXT })
  declare description: string | null;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare sourceStatus: SourceStatus;

  @Column({ type: DataType.UUID })
  declare supersedesId: string | null;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
