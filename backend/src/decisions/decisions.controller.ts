/**
 * The finance lead's questions over HTTP: the queue, one question, what an
 * answer would do, and giving the answer. Thin: it checks the input and
 * calls the decision code.
 */
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { z } from 'zod';
import { ApiErrors, ForRoles } from '../http/api-docs.js';
import { ApiError } from '../http/errors.js';
import { CallerRole, type Role } from '../http/roles.js';
import { TenantContext } from '../http/tenant.js';
import { parse } from '../http/validate.js';
import {
  decide,
  DecisionError,
  previewDecision,
  type DecisionEffect,
} from './apply.js';
import {
  ChoiceDto,
  DecisionDetailDto,
  DecisionEffectDto,
  DecisionListDto,
} from './decisions.dto.js';
import { getDecision, listDecisions, MAX_DECISIONS_PAGE } from './read.js';

const idParams = z.object({ id: z.uuid('Expected the id of a decision.') });

const listQuery = z.object({
  status: z.enum(['open', 'decided'], 'Expected open or decided.').optional(),
  limit: z.coerce
    .number('Expected a whole number.')
    .int('Expected a whole number.')
    .min(1, 'At least 1.')
    .max(MAX_DECISIONS_PAGE, `At most ${MAX_DECISIONS_PAGE}.`)
    .optional(),
  offset: z.coerce
    .number('Expected a whole number.')
    .int('Expected a whole number.')
    .min(0, 'Not below 0.')
    .optional(),
});

const choiceBody = z.object({
  choice: z.record(
    z.string(),
    z.unknown(),
    'Expected the answer as an object.',
  ),
});

/**
 * Runs a preview or an answer and turns the decision code's refusals into
 * the API's errors.
 */
async function applying(work: () => Promise<DecisionEffect>) {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof DecisionError)) {
      throw error;
    }
    if (error.code === 'not_found') {
      throw new ApiError('not_found', error.message);
    }
    if (error.code === 'same_answer') {
      throw new ApiError('conflict', error.message);
    }
    throw new ApiError('validation_error', 'The answer cannot be used.', [
      { path: 'choice', message: error.message },
    ]);
  }
}

/** The decisions, for the finance lead only. */
@ApiTags('decisions')
@Controller('decisions')
export class DecisionsController {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly tenant: TenantContext,
  ) {}

  /** The queue of questions. */
  @Get()
  @ForRoles('finance_lead')
  @ApiOperation({
    summary: 'The questions only the finance lead can answer',
    description:
      'A page of them, open ones first. Each carries its evidence and, where there is a basis, a proposal.',
  })
  @ApiQuery({ name: 'status', required: false, enum: ['open', 'decided'] })
  @ApiQuery({
    name: 'limit',
    required: false,
    example: 25,
    description: 'Questions per page. At most 100.',
  })
  @ApiQuery({ name: 'offset', required: false, example: 0 })
  @ApiOkResponse({ type: DecisionListDto })
  @ApiErrors('validation_error')
  async list(@Query() query: unknown): Promise<DecisionListDto> {
    return listDecisions(
      this.sequelize,
      await this.tenant.id(),
      parse(listQuery, query),
    );
  }

  /** One question with its history and what can be answered. */
  @Get(':id')
  @ForRoles('finance_lead')
  @ApiOperation({
    summary: 'One question, its answers so far and what can be answered',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: DecisionDetailDto })
  @ApiErrors('validation_error', 'not_found')
  async get(@Param() params: unknown): Promise<DecisionDetailDto> {
    const { id } = parse(idParams, params);
    const decision = await getDecision(
      this.sequelize,
      await this.tenant.id(),
      id,
    );
    if (decision === null) {
      throw new ApiError('not_found', 'There is no such decision.');
    }
    return decision;
  }

  /** What an answer would do to the books, without doing it. */
  @Post(':id/preview')
  @HttpCode(200)
  @ForRoles('finance_lead')
  @ApiOperation({
    summary: 'What an answer would do, without doing it',
    description:
      'Applies the answer with the same code as the real thing and rolls it back, so the preview cannot differ from the effect.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: ChoiceDto })
  @ApiOkResponse({ type: DecisionEffectDto })
  @ApiErrors('validation_error', 'not_found', 'conflict')
  async preview(
    @Param() params: unknown,
    @Body() body: unknown,
  ): Promise<DecisionEffectDto> {
    const { id } = parse(idParams, params);
    const { choice } = parse(choiceBody, body);
    const tenantId = await this.tenant.id();
    return applying(() =>
      previewDecision(this.sequelize, tenantId, id, choice),
    );
  }

  /** Gives the answer and books what it unlocks. */
  @Post(':id/answer')
  @HttpCode(200)
  @ForRoles('finance_lead')
  @ApiOperation({
    summary: 'Answer a question and book what it unlocks',
    description:
      'One transaction: the answer is stored and everything it unlocks is booked, or nothing is. Answering again with another answer reverses what the first booked and books it anew; the same answer twice is a conflict.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: ChoiceDto })
  @ApiOkResponse({ type: DecisionEffectDto })
  @ApiErrors('validation_error', 'not_found', 'conflict')
  async answer(
    @Param() params: unknown,
    @Body() body: unknown,
    @CallerRole() role: Role,
  ): Promise<DecisionEffectDto> {
    const { id } = parse(idParams, params);
    const { choice } = parse(choiceBody, body);
    const tenantId = await this.tenant.id();
    return applying(() => decide(this.sequelize, tenantId, id, choice, role));
  }
}
