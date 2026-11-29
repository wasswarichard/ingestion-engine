import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

// Released, not deleted, when the reason no longer applies.
@Table({ tableName: 'posting_hold' })
export class PostingHold extends Model<
  InferAttributes<PostingHold>,
  InferCreationAttributes<PostingHold>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  // Exactly one of the two is set: what the row is about.
  @Column({ type: DataType.UUID })
  declare invoiceVersionId: string | null;

  @Column({ type: DataType.UUID })
  declare bankTransactionId: string | null;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare reason: string;

  @Column({ type: DataType.JSONB })
  declare detail: CreationOptional<Record<string, string>>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;

  @Column({ type: DataType.DATE })
  declare releasedAt: CreationOptional<Date | null>;
}
