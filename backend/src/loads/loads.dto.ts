/** What the loads endpoints take and answer. */
import { ApiProperty } from '@nestjs/swagger';

/** What a stage counted, by name. */
type Counts = Record<string, number>;

/** One stage of a load. */
export class StageDto {
  @ApiProperty({
    enum: ['land', 'parse', 'resolve', 'post', 'match', 'decide'],
  })
  stage!: string;

  @ApiProperty({ enum: ['pending', 'running', 'done', 'failed'] })
  status!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number' },
    description: 'What the stage counted, by name; empty until it is done.',
    example: { rows: 1732, loaded: 1702, duplicates: 30 },
  })
  counts!: Counts;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why the stage failed, written to be read.',
  })
  error!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  startedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  finishedAt!: Date | null;
}

/** One batch of the export and its load. */
export class LoadDto {
  @ApiProperty({ example: 'base' })
  batch!: string;

  @ApiProperty({
    enum: ['not_started', 'pending', 'running', 'done', 'failed'],
  })
  status!: string;

  @ApiProperty({
    description: 'True while a load of this batch is queued or being tried.',
  })
  queued!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why the load failed, written to be read.',
  })
  error!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  startedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  finishedAt!: Date | null;

  @ApiProperty({ type: [StageDto] })
  stages!: StageDto[];
}

/** The body of a request to start a load. */
export class StartLoadDto {
  @ApiProperty({
    example: 'base',
    description: 'The batch: `base`, or `delta-YYYY-MM-DD`.',
  })
  batch!: string;
}

/** What starting a load answers. */
export class StartedLoadDto {
  @ApiProperty({ example: 'base' })
  batch!: string;

  @ApiProperty({
    description:
      'True when this request queued the load; false when it was queued already.',
  })
  queued!: boolean;
}
