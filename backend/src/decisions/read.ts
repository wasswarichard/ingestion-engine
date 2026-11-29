/**
 * Reading the finance lead's questions: the queue, and one question with
 * its history and with what can be answered.
 */
import type { Sequelize } from 'sequelize';
import {
  Account,
  Decision,
  DecisionAnswer,
  Partner,
} from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';

/** One question as the queue shows it. */
export interface DecisionView {
  id: string;
  kind: string;
  /** What it is about, as a fact from the data. */
  subjectKey: string;
  status: 'open' | 'decided';
  /** The evidence shown with the question: counts and totals. */
  subject: Record<string, unknown>;
  /** What the system would choose; null when it has no basis to propose. */
  proposal: Record<string, unknown> | null;
  /** The current answer; null while open. */
  choice: Record<string, unknown> | null;
  decidedBy: string | null;
  decidedAt: Date | null;
}

/** One question with its history and the possible answers. */
export interface DecisionDetail extends DecisionView {
  /** Every answer given, oldest first; the last is the current one. */
  answers: {
    answerNo: number;
    choice: Record<string, unknown>;
    decidedBy: string;
    decidedAt: Date;
  }[];
  /** What an answer can name, for the kinds that name something. */
  options: {
    /** Expense accounts of the chart, for the kinds answered by an account. */
    accounts?: { number: string; name: string }[];
    /** The customer's partners, for a payment that names no invoice. */
    partners?: { partnerNo: string; name: string }[];
  };
}

function view(decision: Decision): DecisionView {
  return {
    id: decision.id,
    kind: decision.kind,
    subjectKey: decision.subjectKey,
    status: decision.status,
    subject: decision.subject,
    proposal: decision.proposal,
    choice: decision.choice ?? null,
    decidedBy: decision.decidedBy ?? null,
    decidedAt: decision.decidedAt ?? null,
  };
}

/** One page of the queue, with how long the queue is. */
export interface DecisionList {
  /** All questions that fit the filter, on every page. */
  total: number;
  /** How many of all questions, whatever the filter, are still open. */
  open: number;
  items: DecisionView[];
}

/** The most questions one page can hold. */
export const MAX_DECISIONS_PAGE = 100;
/** Questions per page when the caller names no number. */
export const DEFAULT_DECISIONS_PAGE = 25;

/**
 * Lists the questions a page at a time, open ones first, then by kind and
 * subject.
 *
 * @param filter `status`: only the open or only the answered ones, all
 *   without it. `limit` and `offset`: which page.
 */
export function listDecisions(
  sequelize: Sequelize,
  tenantId: string,
  filter: { status?: 'open' | 'decided'; limit?: number; offset?: number } = {},
): Promise<DecisionList> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const all = await Decision.findAll({ transaction });
    const key = (decision: Decision) =>
      `${decision.status === 'open' ? 0 : 1} ${decision.kind} ${decision.subjectKey}`;
    const fitting = all
      .filter(
        (decision) =>
          filter.status === undefined || decision.status === filter.status,
      )
      .sort((a, b) => (key(a) < key(b) ? -1 : 1));
    const offset = filter.offset ?? 0;
    return {
      total: fitting.length,
      open: all.filter((decision) => decision.status === 'open').length,
      items: fitting
        .slice(offset, offset + (filter.limit ?? DEFAULT_DECISIONS_PAGE))
        .map(view),
    };
  });
}

/**
 * Reads one question with every answer given so far and what an answer
 * can name.
 *
 * @returns Null when the tenant has no such decision.
 */
export function getDecision(
  sequelize: Sequelize,
  tenantId: string,
  id: string,
): Promise<DecisionDetail | null> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const decision = await Decision.findByPk(id, { transaction });
    if (decision === null) {
      return null;
    }
    const answers = await DecisionAnswer.findAll({
      where: { decisionId: id },
      order: [['answerNo', 'ASC']],
      transaction,
    });
    const options: DecisionDetail['options'] = {};
    if (
      decision.kind === 'expense_account' ||
      decision.kind === 'fx_difference_account'
    ) {
      const accounts = await Account.findAll({
        where: { type: 'expense' },
        order: [['number', 'ASC']],
        transaction,
      });
      options.accounts = accounts.map((account) => ({
        number: account.number,
        name: account.name,
      }));
    }
    if (decision.kind === 'unassigned_payment') {
      const partners = await Partner.findAll({
        order: [['partnerNo', 'ASC']],
        transaction,
      });
      options.partners = partners.map((partner) => ({
        partnerNo: partner.partnerNo,
        name: partner.name,
      }));
    }
    return {
      ...view(decision),
      answers: answers.map((answer) => ({
        answerNo: answer.answerNo,
        choice: answer.choice,
        decidedBy: answer.decidedBy,
        decidedAt: answer.decidedAt,
      })),
      options,
    };
  });
}
