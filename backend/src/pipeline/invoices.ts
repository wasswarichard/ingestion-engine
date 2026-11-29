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

// Stage 3: validate invoice rows and resolve them into invoices and their
// versions.
//
// Every landed row of an invoice file that has no outcome yet gets one:
// loaded (it became a version), duplicate (the same content as a known
// version), or rejected (why). Rows that already have an outcome are not
// looked at again, so running the stage twice changes nothing; and because
// a version is identified by its content, the unchanged rows of a later
// export are recognised as duplicates.

// What is known about one invoice number while the stage runs.
interface KnownInvoice {
  id: string;
  partnerId: string;
  // In the order the versions replaced each other; the last is current.
  // A version is referred to by the source row it came from.
  versions: KnownVersion[];
  // Source row of a version to that version's id.
  versionIdByRow: Map<string, string>;
}

// A row that passed validation, waiting to be placed.
interface Candidate {
  row: RawRecord;
  record: InvoiceRecord;
  hash: string;
  findings: Finding[];
}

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
  // Each new version replaces the current one, so the order of the version
  // numbers is the order of replacement.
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

    const reject = async (
      row: RawRecord,
      reason: string,
      findings: Finding[],
    ) => {
      await row.update(
        { outcome: 'rejected', outcomeReason: reason },
        { transaction },
      );
      counts.rejected += 1;
      counts.issues += await storeFindings(
        sequelize,
        tenantId,
        row.id,
        findings,
        transaction,
      );
    };

    // Files in the order they arrived: the first export before a later one.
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

      // First pass: check every row on its own, and collect the usable
      // ones by invoice number. The rows of one number are placed together,
      // because one of them may correct another.
      const byInvoiceNo = new Map<string, Candidate[]>();
      for (const row of rows) {
        counts.rows += 1;
        const result = validateRow(row, validateInvoice);
        if (!result.ok) {
          await reject(row, result.reason, result.findings);
          continue;
        }
        if (!partners.has(result.value.partnerNo)) {
          await reject(row, 'partner_unknown', [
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

      // Second pass: place the rows of each invoice number.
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
            // The same content again: nothing new, and nothing to report
            // twice.
            await row.update(
              { outcome: 'duplicate', duplicateOfId: placement.of },
              { transaction },
            );
            counts.duplicates += 1;
            continue;
          }
          if (placement.kind === 'conflict') {
            await reject(row, 'conflicts_with_current_version', [
              finding('error', 'conflicts_with_current_version'),
            ]);
            continue;
          }

          const partnerId = (partners.get(record.partnerNo) as Partner).id;
          let invoice = known.get(invoiceNo);
          if (invoice === undefined) {
            const created = await Invoice.create(
              {
                tenantId,
                invoiceNo,
                direction: record.direction,
                partnerId,
              },
              { transaction },
            );
            invoice = {
              id: created.id,
              partnerId,
              versions: [],
              versionIdByRow: new Map(),
            };
            known.set(invoiceNo, invoice);
            counts.invoices += 1;
          } else if (invoice.partnerId !== partnerId) {
            // A later row moves the invoice to another partner. The
            // invoice's partner is part of its identity; this is refused.
            await reject(row, 'partner_differs_from_invoice', [
              finding('error', 'partner_differs_from_invoice', {
                field: 'Partnernr',
              }),
            ]);
            continue;
          }

          const version = await InvoiceVersion.create(
            {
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
                  : (invoice.versionIdByRow.get(
                      placement.supersedes,
                    ) as string),
            },
            { transaction },
          );
          invoice.versions.push({
            ref: row.id,
            contentHash: hash,
            sourceStatus: record.sourceStatus,
          });
          invoice.versionIdByRow.set(row.id, version.id);
          await row.update({ outcome: 'loaded' }, { transaction });
          counts.loaded += 1;
          if (placement.supersedes !== null) {
            counts.corrections += 1;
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
    }
    return counts;
  });
}
