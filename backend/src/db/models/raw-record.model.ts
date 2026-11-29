/**
 * The `raw_record` table: every source row as evidence. Database layer;
 * written by the landing stage, and its outcome by the stages that validate
 * rows.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { idColumn } from './columns.js';

/**
 * What became of a source row: it was loaded, it repeats a row already
 * loaded, or it was rejected.
 */
export type RawRecordOutcome = 'loaded' | 'duplicate' | 'rejected';

/**
 * One row of a file exactly as it was read. The database refuses any change
 * to the row and lets its outcome be written once (the foundation and
 * raw-record-fields migrations).
 */
@Table({ tableName: 'raw_record' })
export class RawRecord extends Model<
  InferAttributes<RawRecord>,
  InferCreationAttributes<RawRecord>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare sourceFileId: string;

  /**
   * Line in the file, the header being line 1. For the bank file: the line
   * on which the transaction starts.
   */
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare lineNo: number;

  /** The row's text as it arrived. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare raw: string;

  /** SHA-256 of the row's text as it arrived. */
  @Column({ type: DataType.CHAR(64), allowNull: false })
  declare rowHash: string;

  /**
   * The row's values by column name, split once at landing; null when the
   * row could not be split.
   */
  @Column({ type: DataType.JSONB })
  declare fields: CreationOptional<Record<string, unknown> | null>;

  /** Null until a later stage has decided what became of the row. */
  @Column({ type: DataType.TEXT })
  declare outcome: CreationOptional<RawRecordOutcome | null>;

  /** Why the row was not loaded; always set on a rejected row. */
  @Column({ type: DataType.TEXT })
  declare outcomeReason: CreationOptional<string | null>;

  /**
   * The row this one duplicates; set exactly when the outcome is
   * `duplicate`.
   */
  @Column({ type: DataType.UUID })
  declare duplicateOfId: CreationOptional<string | null>;

  @Column({ type: DataType.DATE })
  declare createdAt: CreationOptional<Date>;
}
