import { QueryTypes } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import { ImportRun, Tenant } from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';

describe('tenant isolation', () => {
  let db: ScratchDatabase;
  let tenantA: string;
  let tenantB: string;

  beforeAll(async () => {
    // One connection only: every statement in this file runs on the same
    // connection, which is what makes the "does not leak" tests meaningful.
    db = await createScratchDatabase(1);
    await migrateUp(db.sequelize);
    tenantA = await ensureTenant(db.sequelize, 'a', 'Tenant A');
    tenantB = await ensureTenant(db.sequelize, 'b', 'Tenant B');
    await withTenant(db.sequelize, tenantA, (transaction) =>
      ImportRun.create(
        { tenantId: tenantA, batch: 'base', status: 'done' },
        { transaction },
      ),
    );
  });

  afterAll(async () => {
    await db.drop();
  });

  it('returns the same tenant for the same slug', async () => {
    expect(await ensureTenant(db.sequelize, 'a', 'Renamed')).toBe(tenantA);
    expect(tenantB).not.toBe(tenantA);
  });

  it("shows a tenant's rows to that tenant", async () => {
    const runs = await withTenant(db.sequelize, tenantA, (transaction) =>
      ImportRun.findAll({ transaction }),
    );

    expect(runs.map((run) => run.batch)).toEqual(['base']);
    expect(runs[0]?.tenantId).toBe(tenantA);
  });

  it('hides them from another tenant, even without a filter', async () => {
    const runs = await withTenant(db.sequelize, tenantB, (transaction) =>
      ImportRun.findAll({ transaction }),
    );

    expect(runs).toEqual([]);
  });

  it('lets a tenant see only itself in the tenant table', async () => {
    const tenants = await withTenant(db.sequelize, tenantB, (transaction) =>
      Tenant.findAll({ transaction }),
    );

    expect(tenants.map((tenant) => tenant.slug)).toEqual(['b']);
  });

  it('refuses to write a row for another tenant', async () => {
    const write = withTenant(db.sequelize, tenantB, (transaction) =>
      ImportRun.create(
        { tenantId: tenantA, batch: 'forged', status: 'pending' },
        { transaction },
      ),
    );

    await expect(write).rejects.toThrow(/row-level security/);
  });

  it("cannot change another tenant's row", async () => {
    const [changed] = await withTenant(db.sequelize, tenantB, (transaction) =>
      ImportRun.update(
        { status: 'failed' },
        { where: { batch: 'base' }, transaction },
      ),
    );

    expect(changed).toBe(0);
  });

  it('may not delete anything', async () => {
    const remove = withTenant(db.sequelize, tenantA, (transaction) =>
      ImportRun.destroy({ where: { batch: 'base' }, transaction }),
    );

    await expect(remove).rejects.toThrow(/permission denied/);
  });

  it('may not create a tenant', async () => {
    const create = withTenant(db.sequelize, tenantA, (transaction) =>
      Tenant.create({ slug: 'c', name: 'C' }, { transaction }),
    );

    await expect(create).rejects.toThrow(/permission denied/);
  });

  it('hands the connection back without the tenant or the role', async () => {
    await withTenant(db.sequelize, tenantA, (transaction) =>
      ImportRun.findAll({ transaction }),
    );

    // Same connection (the pool has one), outside any tenant transaction.
    const rows = await db.sequelize.query<{ role: string; tenant: string }>(
      `SELECT current_user AS role,
              coalesce(current_setting('app.tenant_id', true), '') AS tenant`,
      { type: QueryTypes.SELECT },
    );

    expect(rows[0]).toEqual({ role: 'ingestion', tenant: '' });
  });

  it('leaves nothing behind when the work fails', async () => {
    const work = withTenant(db.sequelize, tenantB, async (transaction) => {
      await ImportRun.create(
        { tenantId: tenantB, batch: 'half', status: 'pending' },
        { transaction },
      );
      throw new Error('stopped halfway');
    });

    await expect(work).rejects.toThrow('stopped halfway');
    const runs = await withTenant(db.sequelize, tenantB, (transaction) =>
      ImportRun.findAll({ transaction }),
    );
    expect(runs).toEqual([]);
  });

  // The connection has carried a tenant in earlier transactions. PostgreSQL
  // then reports the setting as an empty string, not as missing; the policy
  // must treat both as "no tenant".
  it('shows nothing to the application role when no tenant is set', async () => {
    const rows = await db.sequelize.transaction(async (transaction) => {
      await db.sequelize.query('SET LOCAL ROLE ingestion_app', { transaction });
      return ImportRun.findAll({ transaction });
    });

    expect(rows).toEqual([]);
  });

  it('lets the application role write nothing when no tenant is set', async () => {
    const write = db.sequelize.transaction(async (transaction) => {
      await db.sequelize.query('SET LOCAL ROLE ingestion_app', { transaction });
      return ImportRun.create(
        { tenantId: tenantB, batch: 'no-tenant', status: 'pending' },
        { transaction },
      );
    });

    await expect(write).rejects.toThrow(/row-level security/);
  });
});
