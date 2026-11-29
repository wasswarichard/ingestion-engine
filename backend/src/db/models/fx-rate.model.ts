/**
 * The `fx_rate` table: exchange rates as exported. Database layer; written
 * by the master-data stage.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * The exchange rate of one currency against the euro on one day. A tenant
 * has one rate per day and currency.
 */
@Table({ tableName: 'fx_rate' })
export class FxRate extends Model<
  InferAttributes<FxRate>,
  InferCreationAttributes<FxRate>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare rateDate: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare currency: string;

  /** Units of the currency per 1 EUR, in ten-thousandths; above zero. */
  @Column({ type: DataType.INTEGER, allowNull: false, field: 'rate_e4' })
  declare rateE4: number;

  /** The source row this rate was read from. */
  @Column({ type: DataType.UUID, allowNull: false })
  declare rawRecordId: string;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
