/**
 * Writing many rows with few statements. The stages decide row by row and
 * write at the end of a file or a stage, inside the stage's transaction:
 * one statement per few hundred rows, not one per row (see D79).
 */
import type { Model, ModelStatic, Sequelize, Transaction } from 'sequelize';
import type { MakeNullishOptional } from 'sequelize/lib/utils';

/** A row of a table as it is given to an INSERT: defaults may be left out. */
export type NewRow<M extends Model> = MakeNullishOptional<
  M['_creationAttributes']
>;

/** Rows per INSERT statement. */
export const INSERT_CHUNK = 500;

/**
 * Inserts the rows in the order given, a chunk per statement. A row may
 * refer to one that comes before it.
 *
 * @param chunk Rows per statement.
 */
export async function insertAll<M extends Model>(
  model: ModelStatic<M>,
  rows: NewRow<M>[],
  transaction: Transaction,
  chunk = INSERT_CHUNK,
): Promise<void> {
  for (let start = 0; start < rows.length; start += chunk) {
    await model.bulkCreate(rows.slice(start, start + chunk), { transaction });
  }
}

/** What became of one source row. */
export interface Outcome {
  rawRecordId: string;
  outcome: 'loaded' | 'duplicate' | 'rejected';
  /** Why a row was rejected. */
  reason?: string;
  /** The source row a duplicate repeats. */
  duplicateOfId?: string;
}

/**
 * Records the outcome of many source rows with one statement. Each row's
 * outcome is still written exactly once: the database refuses a second.
 */
export async function setOutcomes(
  sequelize: Sequelize,
  outcomes: Outcome[],
  transaction: Transaction,
): Promise<void> {
  if (outcomes.length === 0) {
    return;
  }
  await sequelize.query(
    `UPDATE raw_record r
     SET outcome = v.outcome, outcome_reason = v.reason,
         duplicate_of_id = v.duplicate_of_id
     FROM unnest($1::uuid[], $2::text[], $3::text[], $4::uuid[])
       AS v (id, outcome, reason, duplicate_of_id)
     WHERE r.id = v.id`,
    {
      bind: [
        outcomes.map((item) => item.rawRecordId),
        outcomes.map((item) => item.outcome),
        outcomes.map((item) => item.reason ?? null),
        outcomes.map((item) => item.duplicateOfId ?? null),
      ],
      transaction,
    },
  );
}

/** Releases the open holds of the given invoice versions or transactions. */
export async function releaseHoldsOf(
  sequelize: Sequelize,
  column: 'invoice_version_id' | 'bank_transaction_id',
  ids: string[],
  transaction: Transaction,
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  await sequelize.query(
    `UPDATE posting_hold SET released_at = now()
     WHERE released_at IS NULL AND ${column} = ANY($1::uuid[])`,
    { bind: [ids], transaction },
  );
}
