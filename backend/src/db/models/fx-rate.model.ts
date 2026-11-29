import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

// One reference rate for one day and currency.
@Table({ tableName: 'fx_rate' })
export class FxRate extends Model<
  InferAttributes<FxRate>,
  InferCreationAttributes<FxRate>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  // A date without time: "2026-03-17".
  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare rateDate: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare currency: string;

  // Units of the currency per 1 EUR, in ten-thousandths.
  @Column({ type: DataType.INTEGER, allowNull: false, field: 'rate_e4' })
  declare rateE4: number;

  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
