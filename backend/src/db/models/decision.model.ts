import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { DecisionKind } from '../../core/decisions/kinds.js';
import { idColumn } from './columns.js';

export type DecisionStatus = 'open' | 'decided';

// A question for the finance lead, with its current answer.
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

  @Column({ type: DataType.TEXT, allowNull: false })
  declare subjectKey: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare status: DecisionStatus;

  @Column({ type: DataType.JSONB })
  declare subject: CreationOptional<Record<string, unknown>>;

  @Column({ type: DataType.JSONB })
  declare proposal: Record<string, unknown> | null;

  @Column({ type: DataType.JSONB })
  declare choice: CreationOptional<Record<string, unknown> | null>;

  @Column({ type: DataType.TEXT })
  declare decidedBy: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare decidedAt: CreationOptional<Date | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
