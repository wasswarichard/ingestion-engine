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

/**
 * Lists the questions, open ones first, then by kind and subject.
 *
 * @param status Only the open or only the answered ones; all without it.
 */
export function listDecisions(
  sequelize: Sequelize,
  tenantId: string,
  status?: 'open' | 'decided',
): Promise<DecisionView[]> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const decisions = await Decision.findAll({
      where: status === undefined ? {} : { status },
      transaction,
    });
    const key = (decision: Decision) =>
      `${decision.status === 'open' ? 0 : 1} ${decision.kind} ${decision.subjectKey}`;
    return decisions.sort((a, b) => (key(a) < key(b) ? -1 : 1)).map(view);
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
