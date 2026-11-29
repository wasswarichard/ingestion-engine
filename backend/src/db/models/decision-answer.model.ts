/**
 * The `decision_answer` table: the history of answers. Database layer;
 * written each time a decision is answered.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

type StoredChoice = Record<string, unknown>;

/**
 * One answer given to a decision. Never changed: the rows of a decision are
 * the history of what was answered, in order.
 */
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

  /** 1 for the first answer, counting up. The highest is the current one. */
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare answerNo: number;

  /** What was chosen; its shape depends on the decision's kind. */
  @Column({ type: DataType.JSONB, allowNull: false })
  declare choice: StoredChoice;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare decidedBy: string;

  @Column({ type: DataType.DATE })
  declare decidedAt: CreationOptional<Date>;
}
