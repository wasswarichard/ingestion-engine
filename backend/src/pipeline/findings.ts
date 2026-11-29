import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import {
  finding,
  type Finding,
  type Validated,
} from '../core/validate/issue.js';
import type { RawRecord } from '../db/models/index.js';

// A row that could not be split into fields at landing cannot be checked.
export function validateRow<T>(
  row: RawRecord,
  validate: (fields: Record<string, unknown>) => Validated<T>,
): Validated<T> {
  if (row.fields === null) {
    return {
      ok: false,
      reason: 'wrong_number_of_fields',
      findings: [finding('error', 'wrong_number_of_fields')],
    };
  }
  return validate(row.fields);
}

// Returns how many were new. The unique key (row, code) decides, so checking
// a row twice reports nothing twice.
export async function storeFindings(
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
