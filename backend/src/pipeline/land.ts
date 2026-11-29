import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import { splitBankJson } from '../core/files/bank-json.js';
import {
  missingColumns,
  planExport,
  type PlannedFile,
} from '../core/files/export-files.js';
import { parseCsv } from '../core/parse/csv.js';
import { decodeText, type TextEncoding } from '../core/parse/encoding.js';
import { RawRecord } from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';
import { StageFailure, type StageCounts } from './stage.js';

// Stage 1, Land: register each file of a batch and store every row of it
// exactly as it arrived, before anything interprets it.

interface LandableRow {
  lineNo: number;
  raw: string;
  // The row's values by column name; null when it could not be split.
  fields: Record<string, unknown> | null;
}

// A file read and split, ready to be written.
interface ReadFile {
  file: PlannedFile;
  sha256: string;
  sizeBytes: number;
  encoding: TextEncoding;
  rows: LandableRow[];
}

const INSERT_CHUNK = 1000;

function sha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

// Reads one file and splits it into rows. Throws a StageFailure when the
// file cannot be used at all; a single bad row is not a reason to fail and
// is landed like any other, to be rejected by the next stage.
async function readExportFile(
  exportDir: string,
  file: PlannedFile,
): Promise<ReadFile> {
  const bytes = await readFile(join(exportDir, file.name));
  const { text, encoding } = decodeText(bytes);
  const common = {
    file,
    sha256: sha256(bytes),
    sizeBytes: bytes.length,
    encoding,
  };

  if (file.kind === 'bank_transactions') {
    const split = splitBankJson(text);
    if (!split.ok) {
      throw new StageFailure(
        split.reason,
        `${file.name} could not be read as a bank statement: ${split.detail}.`,
      );
    }
    return { ...common, rows: split.records };
  }

  const csv = parseCsv(text);
  if (!csv.ok) {
    throw new StageFailure(
      csv.reason,
      `${file.name} could not be read: ${csv.detail}.`,
    );
  }
  const missing = missingColumns(file.kind, csv.table.header);
  if (missing.length > 0) {
    // Only the expected names are mentioned. The first line of a file that
    // has no header at all is a row of data, and must not be quoted.
    throw new StageFailure(
      'missing_columns',
      `${file.name} lacks the column${missing.length > 1 ? 's' : ''} ` +
        `${missing.join(', ')}.`,
    );
  }
  return {
    ...common,
    rows: csv.table.rows.map((row) => ({
      lineNo: row.lineNo,
      raw: row.raw,
      fields: row.values,
    })),
  };
}

// Writes one file and its rows. Returns false when a file with the same
// bytes has been landed before: then nothing is written.
async function writeFile(
  sequelize: Sequelize,
  transaction: Transaction,
  tenantId: string,
  runId: string,
  read: ReadFile,
): Promise<boolean> {
  // The unique key on (tenant, sha256) decides, not a lookup beforehand:
  // two loads of the same file at the same moment cannot both insert it.
  const inserted = await sequelize.query<{ id: string }>(
    `INSERT INTO source_file
       (tenant_id, run_id, name, kind, sha256, size_bytes, encoding, row_count)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (tenant_id, sha256) DO NOTHING
     RETURNING id`,
    {
      bind: [
        tenantId,
        runId,
        read.file.name,
        read.file.kind,
        read.sha256,
        read.sizeBytes,
        read.encoding,
        read.rows.length,
      ],
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  if (inserted.length === 0) {
    return false;
  }
  const sourceFileId = inserted[0].id;
  for (let from = 0; from < read.rows.length; from += INSERT_CHUNK) {
    await RawRecord.bulkCreate(
      read.rows.slice(from, from + INSERT_CHUNK).map((row) => ({
        tenantId,
        sourceFileId,
        lineNo: row.lineNo,
        raw: row.raw,
        rowHash: sha256(row.raw),
        fields: row.fields,
      })),
      { transaction },
    );
  }
  return true;
}

// Lands every file of one batch.
//
// All files are read and checked first. If any of them cannot be used, the
// stage fails before a single row is written. Then each file is written in
// one transaction: a file is in the database completely, with all its
// rows, or not at all.
export async function landBatch(
  sequelize: Sequelize,
  tenantId: string,
  runId: string,
  exportDir: string,
  batchName: string,
): Promise<StageCounts> {
  let names: string[];
  try {
    names = await readdir(exportDir);
  } catch {
    throw new StageFailure(
      'export_folder_missing',
      `The export folder ${exportDir} could not be opened.`,
    );
  }
  const plan = planExport(names);
  const batch = plan.batches.find((candidate) => candidate.name === batchName);
  if (batch === undefined) {
    throw new StageFailure(
      'unknown_batch',
      `The export folder has no files for ${batchName}.`,
    );
  }
  const absent = batch.files.filter((file) => plan.missing.includes(file.name));
  if (absent.length > 0) {
    throw new StageFailure(
      'missing_files',
      `The export is incomplete. Missing: ${absent.map((file) => file.name).join(', ')}.`,
    );
  }

  const files: ReadFile[] = [];
  for (const file of batch.files) {
    files.push(await readExportFile(exportDir, file));
  }

  const counts = { files: 0, rows: 0, filesAlreadyLanded: 0 };
  for (const read of files) {
    const written = await withTenant(sequelize, tenantId, (transaction) =>
      writeFile(sequelize, transaction, tenantId, runId, read),
    );
    if (written) {
      counts.files += 1;
      counts.rows += read.rows.length;
    } else {
      counts.filesAlreadyLanded += 1;
    }
  }
  return counts;
}
