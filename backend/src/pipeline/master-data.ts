import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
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
import type { StageCounts } from './stage.js';

// Stage 2: validate the master data and load it.
//
// Takes every landed row of the chart of accounts, the partner file and the
// rate file that has no outcome yet, and gives it one: loaded, duplicate
// (of which row), or rejected (why). What is noticed about a row is stored
// as an issue against it. Rows that already have an outcome are not looked
// at again, so running the stage twice changes nothing.

// What the stage needs to know about one kind of master data.
interface Loader<T> {
  kind: SourceFileKind;
  validate(fields: Record<string, unknown>): Validated<T>;
  // What identifies a record: two rows with the same key are the same
  // account, partner or rate.
  keyOf(value: T): string;
  // Every record already in the table, by key.
  existing(transaction: Transaction): Promise<Map<string, Known>>;
  insert(
    value: T,
    tenantId: string,
    rawRecordId: string,
    transaction: Transaction,
  ): Promise<unknown>;
}

// A record that is already loaded: the source row it came from, and its
// content as text, to tell a repeat from a contradiction.
interface Known {
  rawRecordId: string;
  content: string;
}

interface Counts {
  rows: number;
  loaded: number;
  duplicates: number;
  rejected: number;
  issues: number;
}

// A record's content as text. Each record type lists its fields in a fixed
// order, so equal records give equal text.
function contentOf(value: object): string {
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
  insert: (account, tenantId, rawRecordId, transaction) =>
    Account.create({ ...account, tenantId, rawRecordId }, { transaction }),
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
  insert: (rate, tenantId, rawRecordId, transaction) =>
    FxRate.create(
      {
        tenantId,
        rawRecordId,
        rateDate: rate.rateDate,
        currency: rate.currency,
        rateE4: rate.rate,
      },
      { transaction },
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
  insert: (partner, tenantId, rawRecordId, transaction) =>
    Partner.create({ ...partner, tenantId, rawRecordId }, { transaction }),
};

// Checks one row. A row that could not be split into fields at landing
// cannot be checked at all.
function validateRow<T>(loader: Loader<T>, row: RawRecord): Validated<T> {
  if (row.fields === null) {
    return {
      ok: false,
      reason: 'wrong_number_of_fields',
      findings: [finding('error', 'wrong_number_of_fields')],
    };
  }
  return loader.validate(row.fields);
}

// Gives every pending row of one kind of file its outcome.
async function loadKind<T extends object>(
  sequelize: Sequelize,
  loader: Loader<T>,
  tenantId: string,
  transaction: Transaction,
): Promise<Counts> {
  const counts: Counts = {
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
    for (const row of rows) {
      counts.rows += 1;
      const result = validateRow(loader, row);
      let findings = result.findings;

      if (!result.ok) {
        await row.update(
          { outcome: 'rejected', outcomeReason: result.reason },
          { transaction },
        );
        counts.rejected += 1;
      } else {
        const key = loader.keyOf(result.value);
        const content = contentOf(result.value);
        const before = known.get(key);
        if (before === undefined) {
          await loader.insert(result.value, tenantId, row.id, transaction);
          known.set(key, { rawRecordId: row.id, content });
          await row.update({ outcome: 'loaded' }, { transaction });
          counts.loaded += 1;
        } else if (before.content === content) {
          // The same record again: nothing new, and nothing to report twice.
          findings = [];
          await row.update(
            { outcome: 'duplicate', duplicateOfId: before.rawRecordId },
            { transaction },
          );
          counts.duplicates += 1;
        } else {
          // The same key with different content. Which of the two is right
          // is not something the import can know, so the first one stays
          // and this row is refused, visibly.
          findings = [finding('error', 'conflicts_with_loaded_record')];
          await row.update(
            {
              outcome: 'rejected',
              outcomeReason: 'conflicts_with_loaded_record',
            },
            { transaction },
          );
          counts.rejected += 1;
        }
      }
      counts.issues += await storeFindings(
        sequelize,
        tenantId,
        row.id,
        findings,
        transaction,
      );
    }
  }
  return counts;
}

// Stores findings against a row and returns how many were new. A finding
// that is already recorded for the row is not stored again: the unique key
// (row, code) decides, so checking a row twice reports nothing twice.
async function storeFindings(
  sequelize: Sequelize,
  tenantId: string,
  rawRecordId: string,
  findings: Finding[],
  transaction: Transaction,
): Promise<number> {
  let added = 0;
  for (const item of findings) {
    const inserted = await sequelize.query(
      `INSERT INTO issue (tenant_id, raw_record_id, code, severity, detail)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (raw_record_id, code) DO NOTHING
       RETURNING id`,
      {
        bind: [
          tenantId,
          rawRecordId,
          item.code,
          item.severity,
          JSON.stringify(item.detail),
        ],
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    added += inserted.length;
  }
  return added;
}

// Reports partners that are probably the same company listed twice, as an
// issue on the later one. Nothing is merged.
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

// Validates and loads accounts, partners and rates in one transaction: the
// master data of a batch is there completely, with every row's outcome, or
// not at all.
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
