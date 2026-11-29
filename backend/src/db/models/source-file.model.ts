import type {
  CreationOptional,
  InferAttributes,
  InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';
import type { SourceFileKind } from '../../core/files/export-files.js';
import { idColumn } from './columns.js';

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

  @Column({ type: DataType.TEXT, allowNull: false })
  declare kind: SourceFileKind;

  @Column({ type: DataType.CHAR(64), allowNull: false })
  declare sha256: string;

  // BIGINT: read back as text.
  @Column({ type: DataType.BIGINT, allowNull: false })
  declare sizeBytes: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare encoding: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare rowCount: number;

  @Column({ type: DataType.DATE })
  declare landedAt: CreationOptional<Date>;
}
