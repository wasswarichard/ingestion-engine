import { Account } from './account.model.js';
import { FxRate } from './fx-rate.model.js';
import { ImportRun } from './import-run.model.js';
import { InvoiceVersion } from './invoice-version.model.js';
import { Invoice } from './invoice.model.js';
import { Issue } from './issue.model.js';
import { Partner } from './partner.model.js';
import { RawRecord } from './raw-record.model.js';
import { RunStage } from './run-stage.model.js';
import { SourceFile } from './source-file.model.js';
import { Tenant } from './tenant.model.js';

export {
  Account,
  FxRate,
  ImportRun,
  Invoice,
  InvoiceVersion,
  Issue,
  Partner,
  RawRecord,
  RunStage,
  SourceFile,
  Tenant,
};

// Every model, for the connection to register.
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
];
