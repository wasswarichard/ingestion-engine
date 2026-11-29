/**
 * Every table as a model, in one place. Database layer. Models declare
 * columns and nothing else: no hooks, no scopes, no logic. The rules live
 * in the migrations and in `core/`.
 */
import { AccountMapping } from './account-mapping.model.js';
import { Account } from './account.model.js';
import { BankTransaction } from './bank-transaction.model.js';
import { DecisionAnswer } from './decision-answer.model.js';
import { Decision } from './decision.model.js';
import { FxRate } from './fx-rate.model.js';
import { ImportRun } from './import-run.model.js';
import { InvoiceVersion } from './invoice-version.model.js';
import { Invoice } from './invoice.model.js';
import { Issue } from './issue.model.js';
import { JournalEntry } from './journal-entry.model.js';
import { JournalLine } from './journal-line.model.js';
import { Partner } from './partner.model.js';
import { PaymentMatch } from './payment-match.model.js';
import { PostingHold } from './posting-hold.model.js';
import { RawRecord } from './raw-record.model.js';
import { RunStage } from './run-stage.model.js';
import { SourceFile } from './source-file.model.js';
import { Tenant } from './tenant.model.js';

export {
  Account,
  AccountMapping,
  BankTransaction,
  Decision,
  DecisionAnswer,
  FxRate,
  ImportRun,
  Invoice,
  InvoiceVersion,
  Issue,
  JournalEntry,
  JournalLine,
  Partner,
  PaymentMatch,
  PostingHold,
  RawRecord,
  RunStage,
  SourceFile,
  Tenant,
};

/**
 * Every model, as registered on a connection.
 */
export const models = [
  Tenant,
  ImportRun,
  RunStage,
  SourceFile,
  RawRecord,
  Partner,
  Account,
  FxRate,
  Issue,
  Invoice,
  InvoiceVersion,
  JournalEntry,
  JournalLine,
  AccountMapping,
  PostingHold,
  BankTransaction,
  PaymentMatch,
  Decision,
  DecisionAnswer,
];
