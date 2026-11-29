/**
 * Stage 2, parse: every pending row of the chart of accounts, the partner
 * file and the exchange-rate file gets an outcome (loaded, duplicate or
 * rejected), and findings are stored as issues. The bank statement is loaded
 * by the same `loadKind` in the match stage.
 */
import type { Sequelize, Transaction } from 'sequelize';
import type { SourceFileKind } from '../core/files/export-files.js';
import {
  validateAccount,
  type AccountRecord,
} from '../core/validate/account.js';
import { validateFxRate, type FxRateRecord } from '../core/validate/fx-rate.js';
import {
  finding,
  type Finding,
  type Validated,
} from '../core/validate/issue.js';
import {
  findDuplicatePartners,
  validatePartner,
  type PartnerRecord,
} from '../core/validate/partner.js';
import {
  Account,
  FxRate,
  Partner,
  RawRecord,
  SourceFile,
} from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import { storeFindings, validateRow } from './findings.js';
import type { StageCounts } from './stage.js';
import { insertAll, setOutcomes, type Outcome } from './writes.js';

/**
 * How one kind of file is loaded: how a row is checked, what makes two rows
 * the same record, and where a record is stored.
 */
export interface Loader<T> {
  /** The kind of file whose rows this loader takes. */
  kind: SourceFileKind;
  /**
   * Checks the values of one row and returns the typed record or the reason it
   * is refused.
   */
  validate(fields: Record<string, unknown>): Validated<T>;
  /**
   * Two rows with the same key are the same account, partner, rate or bank
   * transaction.
   */
  keyOf(value: T): string;
  /** The records already stored, by key. */
  existing(transaction: Transaction): Promise<Map<string, Known>>;
  /** Stores the new records, each with the source row it came from. */
  insertAll(
    rows: { record: T; rawRecordId: string }[],
    tenantId: string,
    transaction: Transaction,
  ): Promise<void>;
}

/**
 * A record that is already stored, as far as a later row with the same key
 * needs it.
 */
export interface Known {
  /** The source row the record was loaded from. */
  rawRecordId: string;
  /**
   * The record as text (see `contentOf`), to tell a repeat from a
   * contradiction.
   */
  content: string;
}

/** What happened to the pending rows of one kind of file. */
export interface LoadCounts {
  /** Rows that had no outcome yet and were looked at. */
  rows: number;
  /** Rows stored as a new record. */
  loaded: number;
  /** Rows that repeat a stored record exactly. */
  duplicates: number;
  /** Rows that cannot be used, or that contradict a stored record. */
  rejected: number;
  /** Findings stored for the first time. */
  issues: number;
}

/**
 * Turns a record into text for comparison. Each record type lists its
 * fields in a fixed order, so equal records give equal text.
 */
export function contentOf(value: object): string {
  return JSON.stringify(value);
}

const accountLoader: Loader<AccountRecord> = {
  kind: 'chart_of_accounts',
  validate: validateAccount,
  keyOf: (account) => account.number,
  async existing(transaction) {
    const rows = await Account.findAll({ transaction });
    return new Map(
      rows.map((row) => [
        row.number,
        {
          rawRecordId: row.rawRecordId,
          content: contentOf({
            number: row.number,
            name: row.name,
            type: row.type,
          }),
        },
      ]),
    );
  },
  insertAll: (rows, tenantId, transaction) =>
    insertAll(
      Account,
      rows.map(({ record, rawRecordId }) => ({
        ...record,
        tenantId,
        rawRecordId,
      })),
      transaction,
    ),
};

const fxRateLoader: Loader<FxRateRecord> = {
  kind: 'fx_rates',
  validate: validateFxRate,
  keyOf: (rate) => `${rate.rateDate} ${rate.currency}`,
  async existing(transaction) {
    const rows = await FxRate.findAll({ transaction });
    return new Map(
      rows.map((row) => [
        `${row.rateDate} ${row.currency}`,
        {
          rawRecordId: row.rawRecordId,
          content: contentOf({
            rateDate: row.rateDate,
            currency: row.currency,
            rate: row.rateE4,
          }),
        },
      ]),
    );
  },
  insertAll: (rows, tenantId, transaction) =>
    insertAll(
      FxRate,
      rows.map(({ record, rawRecordId }) => ({
        tenantId,
        rawRecordId,
        rateDate: record.rateDate,
        currency: record.currency,
        rateE4: record.rate,
      })),
      transaction,
    ),
};

const partnerLoader: Loader<PartnerRecord> = {
  kind: 'partners',
  validate: validatePartner,
  keyOf: (partner) => partner.partnerNo,
  async existing(transaction) {
    const rows = await Partner.findAll({ transaction });
    return new Map(
      rows.map((row) => [
        row.partnerNo,
        {
          rawRecordId: row.rawRecordId,
          content: contentOf({
            partnerNo: row.partnerNo,
            name: row.name,
            type: row.type,
            country: row.country,
            vatId: row.vatId,
            iban: row.iban,
            email: row.email,
            contactPerson: row.contactPerson,
            city: row.city,
            createdOn: row.createdOn,
          }),
        },
      ]),
    );
  },
  insertAll: (rows, tenantId, transaction) =>
    insertAll(
      Partner,
      rows.map(({ record, rawRecordId }) => ({
        ...record,
        tenantId,
        rawRecordId,
      })),
      transaction,
    ),
};

/**
 * Gives every pending row of one kind of file its outcome. Files are taken
 * in the order they landed and rows in line order; a row that already has an
 * outcome is not looked at again. A row with a new key is loaded; one that
 * repeats a stored record is a duplicate; one with the same key and
 * different content is rejected and the first stays (see D42).
 *
 * @param transaction - The stage's transaction; the caller commits it.
 */
export async function loadKind<T extends object>(
  sequelize: Sequelize,
  loader: Loader<T>,
  tenantId: string,
  transaction: Transaction,
): Promise<LoadCounts> {
  const counts: LoadCounts = {
    rows: 0,
    loaded: 0,
    duplicates: 0,
    rejected: 0,
    issues: 0,
  };
  const files = await SourceFile.findAll({
    where: { kind: loader.kind },
    order: [['landedAt', 'ASC']],
    transaction,
  });
  const known = await loader.existing(transaction);

  for (const file of files) {
    const rows = await RawRecord.findAll({
      where: { sourceFileId: file.id, outcome: null },
      order: [['lineNo', 'ASC']],
      transaction,
    });
    const fresh: { record: T; rawRecordId: string }[] = [];
    const outcomes: Outcome[] = [];
    const found: { rawRecordId: string; findings: Finding[] }[] = [];
    for (const row of rows) {
      counts.rows += 1;
      const result = validateRow(row, loader.validate);
      let findings = result.findings;

      if (!result.ok) {
        outcomes.push({
          rawRecordId: row.id,
          outcome: 'rejected',
          reason: result.reason,
        });
        counts.rejected += 1;
      } else {
        const key = loader.keyOf(result.value);
        const content = contentOf(result.value);
        const before = known.get(key);
        if (before === undefined) {
          fresh.push({ record: result.value, rawRecordId: row.id });
          known.set(key, { rawRecordId: row.id, content });
          outcomes.push({ rawRecordId: row.id, outcome: 'loaded' });
          counts.loaded += 1;
        } else if (before.content === content) {
          // Nothing new, and nothing to report twice.
          findings = [];
          outcomes.push({
            rawRecordId: row.id,
            outcome: 'duplicate',
            duplicateOfId: before.rawRecordId,
          });
          counts.duplicates += 1;
        } else {
          // Which of the two is right is not something the import can know: the
          // first stays and this row is refused, visibly.
          findings = [finding('error', 'conflicts_with_loaded_record')];
          outcomes.push({
            rawRecordId: row.id,
            outcome: 'rejected',
            reason: 'conflicts_with_loaded_record',
          });
          counts.rejected += 1;
        }
      }
      found.push({ rawRecordId: row.id, findings });
    }
    // Decided row by row above; written here with a few statements.
    await loader.insertAll(fresh, tenantId, transaction);
    await setOutcomes(sequelize, outcomes, transaction);
    for (const item of found) {
      counts.issues += await storeFindings(
        sequelize,
        tenantId,
        item.rawRecordId,
        item.findings,
        transaction,
      );
    }
  }
  return counts;
}

/**
 * Stores a warning on the later of two partners that look like the same one.
 * Nothing is merged.
 */
async function reportDuplicatePartners(
  sequelize: Sequelize,
  tenantId: string,
  transaction: Transaction,
): Promise<number> {
  const partners = await Partner.findAll({ transaction });
  const rawRecordOf = new Map(
    partners.map((partner) => [partner.partnerNo, partner.rawRecordId]),
  );
  let added = 0;
  for (const hint of findDuplicatePartners(partners)) {
    added += await storeFindings(
      sequelize,
      tenantId,
      rawRecordOf.get(hint.partnerNo) as string,
      [
        finding('warning', 'possible_duplicate_partner', {
          sameAs: hint.sameAs,
          sharedField: hint.sharedField,
        }),
      ],
      transaction,
    );
  }
  return added;
}

/**
 * Loads the chart of accounts, the partners and the exchange rates from the
 * landed rows. One transaction: the master data of a batch is there
 * completely or not at all.
 *
 * @returns `rows`, `loaded`, `duplicates` and `rejected` over the three
 *   files together; `issues` including the warnings about partners that look
 *   like duplicates; and `accounts`, `partners` and `rates` newly loaded.
 */
export async function loadMasterData(
  sequelize: Sequelize,
  tenantId: string,
): Promise<StageCounts> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const accounts = await loadKind(
      sequelize,
      accountLoader,
      tenantId,
      transaction,
    );
    const partners = await loadKind(
      sequelize,
      partnerLoader,
      tenantId,
      transaction,
    );
    const rates = await loadKind(
      sequelize,
      fxRateLoader,
      tenantId,
      transaction,
    );
    const duplicateHints = await reportDuplicatePartners(
      sequelize,
      tenantId,
      transaction,
    );

    return {
      rows: accounts.rows + partners.rows + rates.rows,
      loaded: accounts.loaded + partners.loaded + rates.loaded,
      duplicates: accounts.duplicates + partners.duplicates + rates.duplicates,
      rejected: accounts.rejected + partners.rejected + rates.rejected,
      issues: accounts.issues + partners.issues + rates.issues + duplicateHints,
      accounts: accounts.loaded,
      partners: partners.loaded,
      rates: rates.loaded,
    };
  });
}
