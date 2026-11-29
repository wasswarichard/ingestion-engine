import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

// Never changed: the history of what was answered, in order.
type StoredChoice = Record<string, unknown>;

@Table({ tableName: 'decision_answer' })
export class DecisionAnswer extends Model<
  InferAttributes<DecisionAnswer>,
  InferCreationAttributes<DecisionAnswer>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare decisionId: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare answerNo: number;

  @Column({ type: DataType.JSONB, allowNull: false })
  declare choice: StoredChoice;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare decidedBy: string;

  @Column({ type: DataType.DATE })
  declare decidedAt: CreationOptional<Date>;
}
