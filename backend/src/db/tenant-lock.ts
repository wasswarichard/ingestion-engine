import { QueryTypes, type Sequelize } from 'sequelize';

export type Locked<T> = { acquired: true; value: T } | { acquired: false };

// One load per tenant at a time, across every process. The lock belongs to
// a database session, so it is released when the work ends, when it fails,
// and when the process that holds it dies.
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
