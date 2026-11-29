/**
 * The lock that keeps two loads for the same customer from running at once.
 * Database layer; taken by the load job around a whole load.
 */
import { QueryTypes, type Sequelize } from 'sequelize';

/**
 * What came of trying to take the lock: the work's result, or the fact that
 * another load holds the lock and the work did not run.
 */
export type Locked<T> = { acquired: true; value: T } | { acquired: false };

/**
 * Runs the work only if no other load for this tenant is running, in any
 * process. The lock is held by a database transaction that stays open
 * around the work, so it is released when the work ends, when it fails and
 * when the process that holds it dies.
 *
 * @param work Runs on its own connections, not inside the lock's
 * transaction.
 * @returns The work's result, or `acquired: false` when another load holds
 * the lock; it does not wait for the lock.
 */
export function withTenantLock<T>(
  sequelize: Sequelize,
  tenantId: string,
  work: () => Promise<T>,
): Promise<Locked<T>> {
  return sequelize.transaction(async (transaction) => {
    const [row] = await sequelize.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS locked`,
      { bind: [`load:${tenantId}`], type: QueryTypes.SELECT, transaction },
    );
    if (!row.locked) {
      return { acquired: false };
    }
    return { acquired: true, value: await work() };
  });
}
