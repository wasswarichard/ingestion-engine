import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { PartnerType } from '../../core/validate/partner.js';
import { idColumn } from './columns.js';

// A customer or supplier, as exported.
@Table({ tableName: 'partner' })
export class Partner extends Model<
  InferAttributes<Partner>,
  InferCreationAttributes<Partner>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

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

  // A date without time: "2024-02-01".
  @Column({ type: DataType.DATEONLY })
  declare createdOn: string | null;

  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  @Column({ type: DataType.UUID })
  declare mergedIntoId: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
