/**
 * The `source_file` table: evidence of which files arrived. Database layer;
 * written by the landing stage.
 */
import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { SourceFileKind } from '../../core/files/export-files.js';
import { idColumn } from './columns.js';

/**
 * One file of an export as it arrived. The same bytes are the same file
 * whatever it is called, so a tenant has each content once.
 */
@Table({ tableName: 'source_file' })
export class SourceFile extends Model<
  InferAttributes<SourceFile>,
  InferCreationAttributes<SourceFile>
> {
  @Column(idColumn)
  declare id: CreationOptional<string>;

  @Column({ type: DataType.UUID, allowNull: false })
  declare tenantId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare runId: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare name: string;

  /** Which of the five export files this is. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare kind: SourceFileKind;

  /** SHA-256 of the file's bytes, as 64 lowercase hex digits. */
  @Column({ type: DataType.CHAR(64), allowNull: false })
  declare sha256: string;

  /** BIGINT: read back as text. */
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare sizeBytes: string;

  /** The detected text encoding: `utf-8` or `windows-1252`. */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare encoding: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare rowCount: number;

  @Column({ type: DataType.DATE })
  declare landedAt: CreationOptional<Date>;
}
