/**
 * The `invoice_version` table: what each export said about an invoice.
 * Database layer; written by the invoice stage.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { InvoiceKind, SourceStatus } from '../../core/validate/invoice.js';
import { idColumn } from './columns.js';

/**
 * One state of an invoice as an export gave it. Never changed: the database
 * refuses any update (the invoices migration). A correction is a new
 * version naming the one it replaces; the valid version is the one no other
 * version supersedes.
 */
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

  /** 1 for the first version of an invoice, counting up. */
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare versionNo: number;

  /** The source row this version was read from. */
  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  /**
   * SHA-256 of the normalised content: rows that differ only in date
   * format have the same hash. Unique per invoice.
   */
  @Column({ type: DataType.CHAR(64), allowNull: false })
  declare contentHash: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare invoiceDate: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare dueDate: string;

  /** Three-letter code of the invoice's own currency. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare currency: string;

  /**
   * In the invoice's own currency; negative for a credit note. BIGINT: read
   * back as text.
   */
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare netCents: string;

  /** In the invoice's own currency; negative for a credit note. */
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare vatCents: string;

  /** In the invoice's own currency; negative for a credit note. */
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare grossCents: string;

  /** Whole percent, 0 to 100. */
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare vatRate: number;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare kind: InvoiceKind;

  @Column({ type: DataType.TEXT })
  declare description: string | null;

  /** The status the export gives the row: `open` or `corrected`. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare sourceStatus: SourceStatus;

  /** The version this one replaces; null when it replaces none. */
  @Column({ type: DataType.UUID })
  declare supersedesId: string | null;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
