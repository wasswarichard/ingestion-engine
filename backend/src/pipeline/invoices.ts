/**
 * Stage 3, resolve: every pending invoice row becomes a version of its
 * invoice, a duplicate, or is rejected. A version is identified by its
 * content, so the same row sent again in a later export is a duplicate.
 */
import { randomUUID } from 'node:crypto';
import type { Sequelize, Transaction } from 'sequelize';
import { finding, type Finding } from '../core/validate/issue.js';
import {
  contentHash,
  validateInvoice,
  type InvoiceRecord,
} from '../core/validate/invoice.js';
import { placeRows, type KnownVersion } from '../core/versions.js';
import {
  Invoice,
  InvoiceVersion,
  Partner,
  RawRecord,
  SourceFile,
} from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import { storeFindings, validateRow } from './findings.js';
import type { StageCounts } from './stage.js';
import { insertAll, setOutcomes, type NewRow, type Outcome } from './writes.js';

/** An invoice that is already loaded, with its versions. */
interface KnownInvoice {
  id: string;
  partnerId: string;
  /** In replacement order; the last is current. Referred to by source row. */
  versions: KnownVersion[];
  /** The id of the version each source row became. */
  versionIdByRow: Map<string, string>;
}

/**
 * A row that passed its checks and waits to be placed among the versions of its
 * invoice.
 */
interface Candidate {
  row: RawRecord;
  record: InvoiceRecord;
  /** The content hash of the normalised record. */
  hash: string;
  findings: Finding[];
}

/** The invoices already loaded, by invoice number. */
async function loadKnownInvoices(
  transaction: Transaction,
): Promise<Map<string, KnownInvoice>> {
  const known = new Map<string, KnownInvoice>();
  const byId = new Map<string, KnownInvoice>();
  for (const invoice of await Invoice.findAll({ transaction })) {
    const entry: KnownInvoice = {
      id: invoice.id,
      partnerId: invoice.partnerId,
      versions: [],
      versionIdByRow: new Map(),
    };
    known.set(invoice.invoiceNo, entry);
    byId.set(invoice.id, entry);
  }
  // Version numbers are in the order of replacement.
  const versions = await InvoiceVersion.findAll({
    order: [['versionNo', 'ASC']],
    transaction,
  });
  for (const version of versions) {
    const entry = byId.get(version.invoiceId) as KnownInvoice;
    entry.versions.push({
      ref: version.rawRecordId,
      contentHash: version.contentHash,
      sourceStatus: version.sourceStatus,
    });
    entry.versionIdByRow.set(version.rawRecordId, version.id);
  }
  return known;
}

/**
 * Turns the landed invoice rows into invoices and their versions, in one
 * transaction. A row is rejected when it cannot be read, names an unknown
 * partner, names another partner than its invoice (see D48), or contradicts
 * the current version without being a correction. A correction becomes a new
 * version that replaces the current one (see D18).
 *
 * @returns `rows` looked at; `loaded` (new versions), `duplicates` and
 *   `rejected` among them; `issues` stored; `invoices` seen for the first
 *   time; and `corrections`: new versions that replace an earlier one.
 */
export async function loadInvoices(
  sequelize: Sequelize,
  tenantId: string,
): Promise<StageCounts> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const counts = {
      rows: 0,
      loaded: 0,
      duplicates: 0,
      rejected: 0,
      issues: 0,
      invoices: 0,
      corrections: 0,
    };
    const partners = new Map(
      (await Partner.findAll({ transaction })).map((partner) => [
        partner.partnerNo,
        partner,
      ]),
    );
    const known = await loadKnownInvoices(transaction);

    // Decided row by row below; written per file with a few statements.
    let invoices: NewRow<Invoice>[] = [];
    let versions: NewRow<InvoiceVersion>[] = [];
    let outcomes: Outcome[] = [];
    let found: { rawRecordId: string; findings: Finding[] }[] = [];

    const reject = (row: RawRecord, reason: string, findings: Finding[]) => {
      outcomes.push({ rawRecordId: row.id, outcome: 'rejected', reason });
      counts.rejected += 1;
      found.push({ rawRecordId: row.id, findings });
    };

    const files = await SourceFile.findAll({
      where: { kind: 'invoices' },
      order: [['landedAt', 'ASC']],
      transaction,
    });
    for (const file of files) {
      const rows = await RawRecord.findAll({
        where: { sourceFileId: file.id, outcome: null },
        order: [['lineNo', 'ASC']],
        transaction,
      });

      // The rows of one invoice number are placed together, because one may
      // correct another (see D46).
      const byInvoiceNo = new Map<string, Candidate[]>();
      for (const row of rows) {
        counts.rows += 1;
        const result = validateRow(row, validateInvoice);
        if (!result.ok) {
          reject(row, result.reason, result.findings);
          continue;
        }
        if (!partners.has(result.value.partnerNo)) {
          reject(row, 'partner_unknown', [
            finding('error', 'partner_unknown', { field: 'Partnernr' }),
          ]);
          continue;
        }
        const group = byInvoiceNo.get(result.value.invoiceNo) ?? [];
        group.push({
          row,
          record: result.value,
          hash: contentHash(result.value),
          findings: result.findings,
        });
        byInvoiceNo.set(result.value.invoiceNo, group);
      }

      for (const [invoiceNo, candidates] of byInvoiceNo) {
        const candidateByRow = new Map(
          candidates.map((candidate) => [candidate.row.id, candidate]),
        );
        const placements = placeRows(
          known.get(invoiceNo)?.versions ?? [],
          candidates.map((candidate) => ({
            ref: candidate.row.id,
            contentHash: candidate.hash,
            sourceStatus: candidate.record.sourceStatus,
          })),
        );

        for (const placement of placements) {
          const { row, record, hash, findings } = candidateByRow.get(
            placement.ref,
          ) as Candidate;

          if (placement.kind === 'duplicate') {
            // Nothing new, and nothing to report twice.
            outcomes.push({
              rawRecordId: row.id,
              outcome: 'duplicate',
              duplicateOfId: placement.of,
            });
            counts.duplicates += 1;
            continue;
          }
          if (placement.kind === 'conflict') {
            reject(row, 'conflicts_with_current_version', [
              finding('error', 'conflicts_with_current_version'),
            ]);
            continue;
          }

          const partnerId = (partners.get(record.partnerNo) as Partner).id;
          let invoice = known.get(invoiceNo);
          if (invoice === undefined) {
            // The id is made here, so that the versions can name their
            // invoice before either is written.
            const id = randomUUID();
            invoices.push({
              id,
              tenantId,
              invoiceNo,
              direction: record.direction,
              partnerId,
            });
            invoice = {
              id,
              partnerId,
              versions: [],
              versionIdByRow: new Map(),
            };
            known.set(invoiceNo, invoice);
            counts.invoices += 1;
          } else if (invoice.partnerId !== partnerId) {
            // The invoice's partner is part of its identity.
            reject(row, 'partner_differs_from_invoice', [
              finding('error', 'partner_differs_from_invoice', {
                field: 'Partnernr',
              }),
            ]);
            continue;
          }

          const versionId = randomUUID();
          versions.push({
            id: versionId,
            tenantId,
            invoiceId: invoice.id,
            versionNo: invoice.versions.length + 1,
            rawRecordId: row.id,
            contentHash: hash,
            invoiceDate: record.invoiceDate,
            dueDate: record.dueDate,
            currency: record.currency,
            netCents: String(record.net),
            vatCents: String(record.vat),
            grossCents: String(record.gross),
            vatRate: record.vatRate,
            kind: record.kind,
            description: record.description,
            sourceStatus: record.sourceStatus,
            supersedesId:
              placement.supersedes === null
                ? null
                : (invoice.versionIdByRow.get(placement.supersedes) as string),
          });
          invoice.versions.push({
            ref: row.id,
            contentHash: hash,
            sourceStatus: record.sourceStatus,
          });
          invoice.versionIdByRow.set(row.id, versionId);
          outcomes.push({ rawRecordId: row.id, outcome: 'loaded' });
          counts.loaded += 1;
          if (placement.supersedes !== null) {
            counts.corrections += 1;
          }
          found.push({ rawRecordId: row.id, findings });
        }
      }

      await insertAll(Invoice, invoices, transaction);
      await insertAll(InvoiceVersion, versions, transaction);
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
      invoices = [];
      versions = [];
      outcomes = [];
      found = [];
    }
    return counts;
  });
}
