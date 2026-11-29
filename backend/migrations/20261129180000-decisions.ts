/**
 * Adds decision (a question only the finance lead can answer, with the
 * current answer) and decision_answer (every answer ever given, in order).
 * Enforced by the database: one decision per subject, its subject is fixed,
 * an answered decision cannot be reopened, an answer given cannot be
 * changed, and a mapping that came from a decision names it.
 */
import { DataTypes, literal } from 'sequelize';
import { referenceWithinTenant } from './support/same-tenant.js';
import { isolateByTenant } from './support/tenant-isolation.js';
import type { Migration, MigrationContext } from './types.js';

const id = {
  type: DataTypes.UUID,
  primaryKey: true,
  defaultValue: literal('gen_random_uuid()'),
};

async function up(context: MigrationContext) {
  const { queryInterface, transaction } = context;
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });

  await queryInterface.createTable(
    'decision',
    {
      id,
      tenant_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'tenant', key: 'id' },
      },
      kind: { type: DataTypes.TEXT, allowNull: false },
      // What the decision is about, as a fact from the data and not a
      // database id ('expense_account:<description>'), so that it is
      // found again after any re-run and on the next export.
      subject_key: { type: DataTypes.TEXT, allowNull: false },
      status: { type: DataTypes.TEXT, allowNull: false },
      // The evidence shown with the question: counts and totals.
      subject: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      // What the system would choose. NULL when it has no basis to propose.
      proposal: { type: DataTypes.JSONB, allowNull: true },
      choice: { type: DataTypes.JSONB, allowNull: true },
      decided_by: { type: DataTypes.TEXT, allowNull: true },
      decided_at: { type: DataTypes.DATE, allowNull: true },
      created_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: literal('now()'),
      },
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE decision
      ADD CONSTRAINT decision_subject_unique UNIQUE (tenant_id, subject_key),
      ADD CONSTRAINT decision_status_check
      CHECK (status IN ('open', 'decided')),
      -- Decided means: an answer, by someone, at some time. Open means none.
      ADD CONSTRAINT decision_answer_check
      CHECK ((status = 'decided') = (choice IS NOT NULL)
             AND (status = 'decided') = (decided_by IS NOT NULL)
             AND (status = 'decided') = (decided_at IS NOT NULL))
  `);
  await sql(`
    CREATE FUNCTION decision_subject_fixed() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.kind <> OLD.kind OR NEW.subject_key <> OLD.subject_key
         OR NEW.tenant_id <> OLD.tenant_id THEN
        RAISE EXCEPTION 'decision: what a decision is about cannot be changed';
      END IF;
      IF OLD.status = 'decided' AND NEW.status = 'open' THEN
        RAISE EXCEPTION 'decision: an answered decision cannot be reopened';
      END IF;
      RETURN NEW;
    END
    $$
  `);
  await sql(`
    CREATE TRIGGER decision_subject_fixed
      BEFORE UPDATE ON decision
      FOR EACH ROW EXECUTE FUNCTION decision_subject_fixed()
  `);

  // An answer can be replaced by a later one; none is ever lost or edited.
  await queryInterface.createTable(
    'decision_answer',
    {
      id,
      tenant_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'tenant', key: 'id' },
      },
      decision_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'decision', key: 'id' },
      },
      // 1 for the first answer, counting up. The highest is the current one.
      answer_no: { type: DataTypes.INTEGER, allowNull: false },
      choice: { type: DataTypes.JSONB, allowNull: false },
      decided_by: { type: DataTypes.TEXT, allowNull: false },
      decided_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: literal('now()'),
      },
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE decision_answer
      ADD CONSTRAINT decision_answer_no_unique UNIQUE (decision_id, answer_no),
      ADD CONSTRAINT decision_answer_no_check CHECK (answer_no >= 1)
  `);
  await sql(`
    CREATE FUNCTION decision_answer_immutable() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'decision_answer: an answer given cannot be changed';
    END
    $$
  `);
  await sql(`
    CREATE TRIGGER decision_answer_immutable
      BEFORE UPDATE ON decision_answer
      FOR EACH ROW EXECUTE FUNCTION decision_answer_immutable()
  `);
  await isolateByTenant(context, 'decision_answer');
  await referenceWithinTenant(
    context,
    'decision_answer',
    'decision_id',
    'decision',
  );
  await isolateByTenant(context, 'decision');

  await queryInterface.addColumn(
    'account_mapping',
    'decision_id',
    {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: 'decision', key: 'id' },
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE account_mapping
      ADD CONSTRAINT account_mapping_decision_check
      CHECK ((source = 'decision') = (decision_id IS NOT NULL))
  `);
  await referenceWithinTenant(
    context,
    'account_mapping',
    'decision_id',
    'decision',
  );
}

async function down({ queryInterface, transaction }: MigrationContext) {
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });
  // A mapping that came from a decision cannot outlive the decision table.
  await sql(`DELETE FROM account_mapping WHERE source = 'decision'`);
  await sql(
    'ALTER TABLE account_mapping DROP CONSTRAINT account_mapping_decision_check',
  );
  await queryInterface.removeColumn('account_mapping', 'decision_id', {
    transaction,
  });
  await queryInterface.dropTable('decision_answer', { transaction });
  await sql('DROP FUNCTION decision_answer_immutable()');
  await queryInterface.dropTable('decision', { transaction });
  await sql('DROP FUNCTION decision_subject_fixed()');
}

/** The decisions migration: decisions and the history of their answers. */
export const migration: Migration = {
  name: '20261129180000-decisions',
  up,
  down,
};
