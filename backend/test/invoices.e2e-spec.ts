import { QueryTypes } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import {
  ImportRun,
  Invoice,
  InvoiceVersion,
  Issue,
  RawRecord,
  SourceFile,
} from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { loadInvoices } from '../src/pipeline/invoices.js';
import { landBatch } from '../src/pipeline/land.js';
import { loadMasterData } from '../src/pipeline/master-data.js';
import { findOrCreateRun } from '../src/pipeline/run.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import {
  createSyntheticExport,
  type SyntheticExport,
} from './support/synthetic-export.js';

const HEADER =
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status';

// Invoice rows for the tests. The synthetic export has the customer K00001
// and the supplier L00101.
const row = (
  nr: string,
  net: string,
  vat: string,
  gross: string,
  status = 'open',
  date = '17.03.2026',
) =>
  `${nr};${nr.startsWith('RE') ? 'K00001' : 'L00101'};${date};01.05.2026;EUR;${net};19;${vat};${gross};Rechnung;Testleistung;${status}`;

const A_OPEN = row('RE-2026-00001', '1.000,00', '190,00', '1.190,00');
const A_OPEN_ISO = row(
  'RE-2026-00001',
  '1.000,00',
  '190,00',
  '1.190,00',
  'open',
  '2026-03-17',
);
const A_CORRECTED = row(
  'RE-2026-00001',
  '1.050,00',
  '199,50',
  '1.249,50',
  'corrected',
);
const A_CORRECTED_AGAIN = row(
  'RE-2026-00001',
  '900,00',
  '171,00',
  '1.071,00',
  'corrected',
);
const B_OPEN = row('RE-2026-00002', '200,00', '38,00', '238,00');
const C_INCOMING = row('ER-L00101-00001', '100,00', '19,00', '119,00');

describe('stage 3: invoices and their versions', () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;

  beforeEach(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    files = createSyntheticExport();
  });

  afterEach(async () => {
    files.remove();
    await db.drop();
  });

  function invoices(lines: string[], name = 'invoices.csv') {
    files.write(name, [HEADER, ...lines].join('\r\n') + '\r\n');
  }

  function inTenant<T>(work: Parameters<typeof withTenant<T>>[2]) {
    return withTenant(db.sequelize, tenantId, work);
  }

  // Lands the first export and loads its master data and invoices.
  async function loadBase() {
    const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, run.id, files.dir, 'base');
    await loadMasterData(db.sequelize, tenantId);
    return loadInvoices(db.sequelize, tenantId);
  }

  // Finishes the first run, then lands and loads a later export.
  async function loadDelta(lines: string[]) {
    await inTenant((transaction) =>
      ImportRun.update(
        { status: 'done' },
        { where: { batch: 'base' }, transaction },
      ),
    );
    invoices(lines, 'invoices_delta_2026-10-31.csv');
    const run = await findOrCreateRun(
      db.sequelize,
      tenantId,
      'delta-2026-10-31',
    );
    await landBatch(
      db.sequelize,
      tenantId,
      run.id,
      files.dir,
      'delta-2026-10-31',
    );
    return loadInvoices(db.sequelize, tenantId);
  }

  // Line, outcome and reason of every row of a file.
  function outcomes(fileName = 'invoices.csv') {
    return inTenant(async (transaction) => {
      const file = await SourceFile.findOne({
        where: { name: fileName },
        transaction,
      });
      const rows = await RawRecord.findAll({
        where: { sourceFileId: file?.id },
        order: [['lineNo', 'ASC']],
        transaction,
      });
      return rows.map((item) => [
        item.lineNo,
        item.outcome,
        item.outcomeReason,
      ]);
    });
  }

  // The versions of an invoice as "number:status:gross", oldest first.
  function versions(invoiceNo: string) {
    return inTenant(async (transaction) => {
      const invoice = await Invoice.findOne({
        where: { invoiceNo },
        transaction,
      });
      const rows = await InvoiceVersion.findAll({
        where: { invoiceId: invoice?.id },
        order: [['versionNo', 'ASC']],
        transaction,
      });
      return rows.map(
        (item) => `${item.versionNo}:${item.sourceStatus}:${item.grossCents}`,
      );
    });
  }

  // What the view shows as valid: "invoice number:gross", by number.
  async function current() {
    return inTenant(async (transaction) => {
      const rows = await db.sequelize.query<{ line: string }>(
        `SELECT i.invoice_no || ':' || c.gross_cents AS line
         FROM invoice_current c JOIN invoice i ON i.id = c.invoice_id
         ORDER BY i.invoice_no`,
        { type: QueryTypes.SELECT, transaction },
      );
      return rows.map((item) => item.line);
    });
  }

  async function issues(fileName = 'invoices.csv') {
    const rows = await db.sequelize.query<{ line: string }>(
      `SELECT r.line_no || ' ' || i.severity || ' ' || i.code AS line
       FROM issue i
       JOIN raw_record r ON r.id = i.raw_record_id
       JOIN source_file f ON f.id = r.source_file_id
       WHERE f.name = $1
       ORDER BY r.line_no, i.code`,
      { bind: [fileName], type: QueryTypes.SELECT },
    );
    return rows.map((item) => item.line);
  }

  it('loads each invoice as an invoice with one version', async () => {
    invoices([A_OPEN, B_OPEN, C_INCOMING]);

    const counts = await loadBase();

    expect(counts).toEqual({
      rows: 3,
      loaded: 3,
      duplicates: 0,
      rejected: 0,
      issues: 0,
      invoices: 3,
      corrections: 0,
    });
    expect(await outcomes()).toEqual([
      [2, 'loaded', null],
      [3, 'loaded', null],
      [4, 'loaded', null],
    ]);
    expect(await current()).toEqual([
      'ER-L00101-00001:11900',
      'RE-2026-00001:119000',
      'RE-2026-00002:23800',
    ]);
  });

  it('stores the version typed, in cents, with its source row and partner', async () => {
    invoices([A_OPEN, C_INCOMING]);
    await loadBase();

    await inTenant(async (transaction) => {
      const invoice = await Invoice.findOne({
        where: { invoiceNo: 'RE-2026-00001' },
        transaction,
      });
      expect(invoice?.direction).toBe('outgoing');
      const version = await InvoiceVersion.findOne({
        where: { invoiceId: invoice?.id },
        transaction,
      });
      expect(version).toMatchObject({
        versionNo: 1,
        invoiceDate: '2026-03-17',
        dueDate: '2026-05-01',
        currency: 'EUR',
        netCents: '100000',
        vatCents: '19000',
        grossCents: '119000',
        vatRate: 19,
        kind: 'invoice',
        description: 'Testleistung',
        sourceStatus: 'open',
        supersedesId: null,
      });
      expect(version?.contentHash).toMatch(/^[0-9a-f]{64}$/);
      const source = await RawRecord.findByPk(version?.rawRecordId, {
        transaction,
      });
      expect(source?.lineNo).toBe(2);

      const incoming = await Invoice.findOne({
        where: { invoiceNo: 'ER-L00101-00001' },
        transaction,
      });
      expect(incoming?.direction).toBe('incoming');
      expect(incoming?.partnerId).not.toBe(invoice?.partnerId);
    });
  });

  it('changes nothing when it is run again', async () => {
    invoices([A_OPEN, B_OPEN]);
    await loadBase();

    const again = await loadInvoices(db.sequelize, tenantId);

    expect(again).toEqual({
      rows: 0,
      loaded: 0,
      duplicates: 0,
      rejected: 0,
      issues: 0,
      invoices: 0,
      corrections: 0,
    });
    expect(await versions('RE-2026-00001')).toEqual(['1:open:119000']);
  });

  it('marks an identical row as a duplicate of the first', async () => {
    invoices([A_OPEN, B_OPEN, A_OPEN]);

    const counts = await loadBase();

    expect(counts).toMatchObject({ loaded: 2, duplicates: 1, invoices: 2 });
    const rows = await inTenant(async (transaction) =>
      RawRecord.findAll({
        where: { outcome: 'duplicate' },
        transaction,
      }),
    );
    const first = await inTenant((transaction) =>
      RawRecord.findOne({ where: { lineNo: 2, raw: A_OPEN }, transaction }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].lineNo).toBe(4);
    expect(rows[0].duplicateOfId).toBe(first?.id);
  });

  it('marks a row that differs only in date spelling as a duplicate', async () => {
    invoices([A_OPEN, A_OPEN_ISO]);

    const counts = await loadBase();

    expect(counts).toMatchObject({ loaded: 1, duplicates: 1, corrections: 0 });
    expect(await versions('RE-2026-00001')).toEqual(['1:open:119000']);
  });

  it('lets the corrected row replace the open one', async () => {
    invoices([A_OPEN, A_CORRECTED]);

    const counts = await loadBase();

    expect(counts).toMatchObject({ loaded: 2, invoices: 1, corrections: 1 });
    expect(await versions('RE-2026-00001')).toEqual([
      '1:open:119000',
      '2:corrected:124950',
    ]);
    expect(await current()).toEqual(['RE-2026-00001:124950']);
  });

  it('gives the same versions when the corrected row comes first in the file', async () => {
    invoices([A_CORRECTED, B_OPEN, A_OPEN]);

    await loadBase();

    expect(await versions('RE-2026-00001')).toEqual([
      '1:open:119000',
      '2:corrected:124950',
    ]);
    expect(await current()).toEqual([
      'RE-2026-00001:124950',
      'RE-2026-00002:23800',
    ]);
    await inTenant(async (transaction) => {
      const rows = await InvoiceVersion.findAll({
        order: [['versionNo', 'ASC']],
        include: [],
        transaction,
      });
      const open = rows.find(
        (item) => item.sourceStatus === 'open' && item.grossCents === '119000',
      );
      const corrected = rows.find((item) => item.sourceStatus === 'corrected');
      expect(corrected?.supersedesId).toBe(open?.id);
    });
  });

  describe('when a later export arrives', () => {
    it('recognises unchanged rows, adds new invoices and applies corrections', async () => {
      invoices([A_OPEN, B_OPEN]);
      await loadBase();

      const counts = await loadDelta([
        // Unchanged, and the same again with the date spelled differently.
        B_OPEN,
        A_OPEN_ISO.replace('RE-2026-00001', 'RE-2026-00002')
          .replace('1.000,00', '200,00')
          .replace('190,00', '38,00')
          .replace('1.190,00', '238,00'),
        // A correction of a known invoice.
        A_CORRECTED,
        // A new invoice.
        row('RE-2026-00003', '50,00', '9,50', '59,50'),
      ]);

      expect(counts).toEqual({
        rows: 4,
        loaded: 2,
        duplicates: 2,
        rejected: 0,
        issues: 0,
        invoices: 1,
        corrections: 1,
      });
      expect(await outcomes('invoices_delta_2026-10-31.csv')).toEqual([
        [2, 'duplicate', null],
        [3, 'duplicate', null],
        [4, 'loaded', null],
        [5, 'loaded', null],
      ]);
      expect(await versions('RE-2026-00001')).toEqual([
        '1:open:119000',
        '2:corrected:124950',
      ]);
      expect(await current()).toEqual([
        'RE-2026-00001:124950',
        'RE-2026-00002:23800',
        'RE-2026-00003:5950',
      ]);
    });

    it('names the version of the first export as the one a duplicate repeats', async () => {
      invoices([A_OPEN]);
      await loadBase();

      // With a second row, so that the file is not byte for byte the first
      // one (which would be recognised at landing and not read at all).
      await loadDelta([A_OPEN, B_OPEN]);

      const [repeat, original] = await inTenant(async (transaction) => {
        const rows = await RawRecord.findAll({
          where: { raw: A_OPEN },
          order: [['createdAt', 'ASC']],
          transaction,
        });
        return [
          rows.find((item) => item.outcome === 'duplicate'),
          rows.find((item) => item.outcome === 'loaded'),
        ];
      });
      expect(repeat?.duplicateOfId).toBe(original?.id);
    });

    it('lets a second correction replace the first', async () => {
      invoices([A_OPEN, A_CORRECTED]);
      await loadBase();

      const counts = await loadDelta([A_CORRECTED_AGAIN]);

      expect(counts).toMatchObject({ loaded: 1, corrections: 1, invoices: 0 });
      expect(await versions('RE-2026-00001')).toEqual([
        '1:open:119000',
        '2:corrected:124950',
        '3:corrected:107100',
      ]);
      expect(await current()).toEqual(['RE-2026-00001:107100']);
    });

    it('treats a row that repeats an already replaced version as a duplicate', async () => {
      invoices([A_OPEN, A_CORRECTED]);
      await loadBase();

      const counts = await loadDelta([A_OPEN]);

      expect(counts).toMatchObject({ loaded: 0, duplicates: 1 });
      expect(await current()).toEqual(['RE-2026-00001:124950']);
    });

    it('refuses an open row that contradicts the current version, and keeps it', async () => {
      invoices([A_OPEN]);
      await loadBase();

      const counts = await loadDelta([
        row('RE-2026-00001', '500,00', '95,00', '595,00'),
      ]);

      expect(counts).toMatchObject({ loaded: 0, rejected: 1 });
      expect(await outcomes('invoices_delta_2026-10-31.csv')).toEqual([
        [2, 'rejected', 'conflicts_with_current_version'],
      ]);
      expect(await issues('invoices_delta_2026-10-31.csv')).toEqual([
        '2 error conflicts_with_current_version',
      ]);
      expect(await current()).toEqual(['RE-2026-00001:119000']);
    });
  });

  it('rejects rows it cannot use, says why, and loads the rest', async () => {
    invoices([
      A_OPEN,
      'RE-2026-00009;K00001;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.250,00;Rechnung;Testleistung;open',
      'RE-2026-00010;K00999;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
      'RE-2026-00011;K00001;31.02.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
      'RE-2026-00012;K00001;17.03.2026',
      B_OPEN,
    ]);

    const counts = await loadBase();

    expect(await outcomes()).toEqual([
      [2, 'loaded', null],
      [3, 'rejected', 'amounts_do_not_add_up'],
      [4, 'rejected', 'partner_unknown'],
      [5, 'rejected', 'invoice_date_invalid'],
      [6, 'rejected', 'wrong_number_of_fields'],
      [7, 'loaded', null],
    ]);
    expect(counts).toMatchObject({
      rows: 6,
      loaded: 2,
      rejected: 4,
      issues: 4,
    });
    expect(await issues()).toEqual([
      '3 error amounts_do_not_add_up',
      '4 error partner_unknown',
      '5 error invoice_date_invalid',
      '6 error wrong_number_of_fields',
    ]);
    expect(await current()).toEqual([
      'RE-2026-00001:119000',
      'RE-2026-00002:23800',
    ]);
  });

  it('refuses two open rows of one number that differ, and keeps the first', async () => {
    invoices([A_OPEN, row('RE-2026-00001', '500,00', '95,00', '595,00')]);

    await loadBase();

    expect(await outcomes()).toEqual([
      [2, 'loaded', null],
      [3, 'rejected', 'conflicts_with_current_version'],
    ]);
  });

  it('refuses a correction that moves the invoice to another partner', async () => {
    // A second customer, so that the partner exists and the direction fits.
    files.write(
      'partners.csv',
      Buffer.from(
        [
          'partner_no,name,type,country,vat_id,iban,email,contact_person,city,created',
          'K00001,Erste GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
          'K00002,Zweite GmbH,customer,DE,DE000000002,DE00000000000000000002,b@test.example,B,Ulm,01.02.2024',
          'L00101,Lieferant KG,supplier,DE,DE000000003,DE00000000000000000003,c@test.example,C,Ulm,01.02.2024',
        ].join('\r\n') + '\r\n',
        'latin1',
      ),
    );
    invoices([A_OPEN, A_CORRECTED.replace('K00001', 'K00002')]);

    await loadBase();

    expect(await outcomes()).toEqual([
      [2, 'loaded', null],
      [3, 'rejected', 'partner_differs_from_invoice'],
    ]);
    expect(await current()).toEqual(['RE-2026-00001:119000']);
  });

  it('loads a row whose gross is a cent off and reports it once', async () => {
    const offByACent = row('RE-2026-00004', '1.000,00', '190,00', '1.190,01');
    invoices([offByACent, offByACent]);

    const counts = await loadBase();

    expect(counts).toMatchObject({ loaded: 1, duplicates: 1, issues: 1 });
    expect(await issues()).toEqual(['2 warning gross_off_by_one_cent']);
    expect(await current()).toEqual(['RE-2026-00004:119001']);
  });

  it('accounts for every row: loaded, duplicate and rejected add up', async () => {
    invoices([A_OPEN, A_OPEN, A_CORRECTED, 'broken', B_OPEN]);

    const counts = await loadBase();

    expect(counts.loaded + counts.duplicates + counts.rejected).toBe(
      counts.rows,
    );
    const pending = await db.sequelize.query(
      `SELECT r.id FROM raw_record r
       JOIN source_file f ON f.id = r.source_file_id
       WHERE f.kind = 'invoices' AND r.outcome IS NULL`,
      { type: QueryTypes.SELECT },
    );
    expect(pending).toEqual([]);
  });

  it('never lets a stored version be changed', async () => {
    invoices([A_OPEN]);
    await loadBase();

    const change = inTenant((transaction) =>
      InvoiceVersion.update(
        { grossCents: '1' },
        { where: { versionNo: 1 }, transaction },
      ),
    );

    await expect(change).rejects.toThrow(/cannot be changed/);
    expect(await versions('RE-2026-00001')).toEqual(['1:open:119000']);
  });

  it('shows each tenant only its own valid versions', async () => {
    invoices([A_OPEN]);
    await loadBase();
    const other = await ensureTenant(db.sequelize, 'other', 'Other GmbH');

    const seen = await withTenant(db.sequelize, other, (transaction) =>
      db.sequelize.query('SELECT id FROM invoice_current', {
        type: QueryTypes.SELECT,
        transaction,
      }),
    );

    expect(seen).toEqual([]);
  });

  it('loads nothing at all when something unexpected fails', async () => {
    invoices([A_OPEN, B_OPEN]);
    const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, run.id, files.dir, 'base');
    await loadMasterData(db.sequelize, tenantId);
    // Make the second invoice fail inside the stage's transaction.
    await db.sequelize.query(
      `ALTER TABLE invoice_version ADD CONSTRAINT test_refuse CHECK (gross_cents <> 23800) NOT VALID`,
    );

    await expect(loadInvoices(db.sequelize, tenantId)).rejects.toThrow(
      /test_refuse/,
    );

    await inTenant(async (transaction) => {
      expect(await Invoice.count({ transaction })).toBe(0);
      expect(await InvoiceVersion.count({ transaction })).toBe(0);
      expect(
        await Issue.count({
          where: { code: 'conflicts_with_current_version' },
          transaction,
        }),
      ).toBe(0);
    });
    expect(await outcomes()).toEqual([
      [2, null, null],
      [3, null, null],
    ]);
  });
});
