/**
 * The `partner` table: master data. Database layer; written by the
 * master-data stage and by merge decisions.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { PartnerType } from '../../core/validate/partner.js';
import { idColumn } from './columns.js';

/**
 * One customer or supplier of the tenant, stored as exported: an empty
 * value is null, and a wrong-looking value is kept and reported as an
 * issue.
 */
@Table({ tableName: 'partner' })
export class Partner extends Model<
  InferAttributes<Partner>,
  InferCreationAttributes<Partner>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  /** The partner's number in the export; unique per tenant. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare partnerNo: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare name: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare type: PartnerType;

  @Column({ type: DataType.TEXT })
  declare country: string | null;

  @Column({ type: DataType.TEXT })
  declare vatId: string | null;

  @Column({ type: DataType.TEXT })
  declare iban: string | null;

  @Column({ type: DataType.TEXT })
  declare email: string | null;

  @Column({ type: DataType.TEXT })
  declare contactPerson: string | null;

  @Column({ type: DataType.TEXT })
  declare city: string | null;

  /**
   * The creation date given in the export; null when it gives none that
   * can be read. Not the time this row was stored.
   */
  @Column({ type: DataType.DATEONLY })
  declare createdOn: string | null;

  /** The source row this partner was read from. */
  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  /**
   * The partner this one was merged into by a decision; null when it was
   * not merged.
   */
  @Column({ type: DataType.UUID })
  declare mergedIntoId: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
