/**
 * The `decision` table: the questions put to the finance lead. Database
 * layer; written by the decide stage and when an answer is given.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { DecisionKind } from '../../core/decisions/kinds.js';
import { idColumn } from './columns.js';

/** Whether a decision still waits for an answer or has one. */
export type DecisionStatus = 'open' | 'decided';

/**
 * One question only the finance lead can answer, with its current answer.
 * A tenant has one decision per subject key.
 */
@Table({ tableName: 'decision' })
export class Decision extends Model<
  InferAttributes<Decision>,
  InferCreationAttributes<Decision>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare kind: DecisionKind;

  /**
   * What the decision is about, as a fact from the data and not a database
   * id, so that it is found again after a re-run and on the next export.
   */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare subjectKey: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare status: DecisionStatus;

  /** The evidence shown with the question: counts and totals. */
  @Column({ type: DataType.JSONB })
  declare subject: CreationOptional<Record<string, unknown>>;

  /** What the system would choose; null when it has no basis to propose. */
  @Column({ type: DataType.JSONB })
  declare proposal: Record<string, unknown> | null;

  /** The current answer; null while the decision is open. */
  @Column({ type: DataType.JSONB })
  declare choice: CreationOptional<Record<string, unknown> | null>;

  /** Who gave the current answer; null while the decision is open. */
  @Column({ type: DataType.TEXT })
  declare decidedBy: CreationOptional<string | null>;

  /** When the current answer was given; null while the decision is open. */
  @Column({ type: DataType.DATE })
  declare decidedAt: CreationOptional<Date | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
