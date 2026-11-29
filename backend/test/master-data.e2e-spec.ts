import { QueryTypes } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import {
  Account,
  FxRate,
  Issue,
  Partner,
  RawRecord,
  SourceFile,
} from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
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

const PARTNER_HEADER =
  'partner_no,name,type,country,vat_id,iban,email,contact_person,city,created';

describe('stage 2: validating and loading master data', () => {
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

  async function land() {
    const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, run.id, files.dir, 'base');
  }

  function load() {
    return loadMasterData(db.sequelize, tenantId);
  }

  function partners(lines: string[]) {
    files.write(
      'partners.csv',
      Buffer.from([PARTNER_HEADER, ...lines].join('\r\n') + '\r\n', 'latin1'),
    );
  }

  function inTenant<T>(work: Parameters<typeof withTenant<T>>[2]) {
    return withTenant(db.sequelize, tenantId, work);
  }

  // The outcome of every row of a file, in file order.
  async function outcomes(fileName: string) {
    return inTenant(async (transaction) => {
      const file = await SourceFile.findOne({
        where: { name: fileName },
        order: [['landedAt', 'DESC']],
        transaction,
      });
      const rows = await RawRecord.findAll({
        where: { sourceFileId: file?.id },
        order: [['lineNo', 'ASC']],
        transaction,
      });
      return rows.map((row) => [row.lineNo, row.outcome, row.outcomeReason]);
    });
  }

  // Every issue as "line severity code", for one file.
  async function issues(fileName: string) {
    const rows = await db.sequelize.query<{ line: string }>(
      `SELECT r.line_no || ' ' || i.severity || ' ' || i.code AS line
       FROM issue i
       JOIN raw_record r ON r.id = i.raw_record_id
       JOIN source_file f ON f.id = r.source_file_id
       WHERE f.name = $1
       ORDER BY r.line_no, i.code`,
      { bind: [fileName], type: QueryTypes.SELECT },
    );
    return rows.map((row) => row.line);
  }

  it('loads accounts, partners and rates and gives every row an outcome', async () => {
    await land();

    const counts = await load();

    expect(counts).toEqual({
      rows: 5,
      loaded: 5,
      duplicates: 0,
      rejected: 0,
      // The two synthetic account numbers do not pass the IBAN checksum.
      issues: 2,
      accounts: 2,
      partners: 2,
      rates: 1,
    });
    expect(await outcomes('chart_of_accounts.csv')).toEqual([
      [2, 'loaded', null],
      [3, 'loaded', null],
    ]);
    expect(await outcomes('partners.csv')).toEqual([
      [2, 'loaded', null],
      [3, 'loaded', null],
    ]);
    expect(await outcomes('fx_rates.csv')).toEqual([[2, 'loaded', null]]);
  });

  it('stores each record typed, with the source row it came from', async () => {
    await land();
    await load();

    await inTenant(async (transaction) => {
      const partner = await Partner.findOne({
        where: { partnerNo: 'K00001' },
        transaction,
      });
      expect(partner).toMatchObject({
        name: 'Prüfstand Süd GmbH',
        type: 'customer',
        country: 'DE',
        vatId: 'DE000000001',
        city: 'Köln',
        createdOn: '2024-02-01',
        mergedIntoId: null,
      });
      const source = await RawRecord.findByPk(partner?.rawRecordId, {
        transaction,
      });
      expect(source?.lineNo).toBe(2);

      const account = await Account.findOne({
        where: { number: '1200' },
        transaction,
      });
      expect(account).toMatchObject({ name: 'Forderungen', type: 'asset' });

      const rate = await FxRate.findOne({ transaction });
      expect(rate).toMatchObject({
        rateDate: '2026-03-17',
        currency: 'USD',
        rateE4: 10900,
      });
    });
  });

  it('leaves the rows of other files without an outcome', async () => {
    await land();
    await load();

    expect(await outcomes('invoices.csv')).toEqual([
      [2, null, null],
      [3, null, null],
      [4, null, null],
    ]);
  });

  it('changes nothing when it is run again', async () => {
    await land();
    await load();

    const again = await load();

    expect(again).toEqual({
      rows: 0,
      loaded: 0,
      duplicates: 0,
      rejected: 0,
      issues: 0,
      accounts: 0,
      partners: 0,
      rates: 0,
    });
    await inTenant(async (transaction) => {
      expect(await Partner.count({ transaction })).toBe(2);
      expect(await Account.count({ transaction })).toBe(2);
      expect(await FxRate.count({ transaction })).toBe(1);
      expect(await Issue.count({ transaction })).toBe(2);
    });
  });

  it('loads a partner with questionable data and reports what is questionable', async () => {
    partners([
      'K00018,Ohne Land GmbH,customer,,DE000000018,DE00000000000000000018,a@test.example,A,Köln,07.09.2025',
      'K00043,Kurze Nummer e.K.,customer,DE,DE12345,DE00000000000000000043,b@test.example,B,Ulm,03.12.2024',
      'K00059,Ohne Nummer AG,customer,FR,n/a,FR0000000000000000000059,c@test.example,C,,30.08.2023',
    ]);
    await land();

    const counts = await load();

    expect(counts.partners).toBe(3);
    expect(counts.rejected).toBe(0);
    expect(await issues('partners.csv')).toEqual([
      '2 warning country_missing',
      '2 info iban_checksum_failed',
      '3 info iban_checksum_failed',
      '3 warning vat_id_invalid',
      '4 info iban_checksum_failed',
      '4 warning vat_id_missing',
    ]);
    await inTenant(async (transaction) => {
      const noCountry = await Partner.findOne({
        where: { partnerNo: 'K00018' },
        transaction,
      });
      expect(noCountry?.country).toBeNull();
      const noVat = await Partner.findOne({
        where: { partnerNo: 'K00059' },
        transaction,
      });
      // Kept as exported, not replaced by nothing.
      expect(noVat?.vatId).toBe('n/a');
      expect(noVat?.city).toBeNull();
    });
  });

  it('rejects a row it cannot use, says why, and loads the rest', async () => {
    partners([
      'K00001,Gut GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
      'X1,Falsche Nummer,customer,DE,DE000000002,DE00000000000000000002,b@test.example,B,Ulm,01.02.2024',
      'K00003,,customer,DE,DE000000003,DE00000000000000000003,c@test.example,C,Ulm,01.02.2024',
      'K00004,Zu kurz,customer',
      'K00005,Auch gut KG,customer,DE,DE000000005,DE00000000000000000005,e@test.example,E,Kiel,01.02.2024',
    ]);
    await land();

    const counts = await load();

    expect(await outcomes('partners.csv')).toEqual([
      [2, 'loaded', null],
      [3, 'rejected', 'partner_no_invalid'],
      [4, 'rejected', 'name_missing'],
      [5, 'rejected', 'wrong_number_of_fields'],
      [6, 'loaded', null],
    ]);
    expect(counts.partners).toBe(2);
    expect(counts.rejected).toBe(3);
    expect(
      (await issues('partners.csv')).filter((line) => line.includes('error')),
    ).toEqual([
      '3 error partner_no_invalid',
      '4 error name_missing',
      '5 error wrong_number_of_fields',
    ]);
  });

  it('marks a repeated row as a duplicate of the first, without repeating its issues', async () => {
    const line =
      'K00001,Doppelt GmbH,customer,,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024';
    partners([line, line]);
    await land();

    const counts = await load();

    expect(counts.partners).toBe(1);
    expect(counts.duplicates).toBe(1);
    const rows = await inTenant(async (transaction) => {
      const file = await SourceFile.findOne({
        where: { name: 'partners.csv' },
        transaction,
      });
      return RawRecord.findAll({
        where: { sourceFileId: file?.id },
        order: [['lineNo', 'ASC']],
        transaction,
      });
    });
    expect(rows[1].outcome).toBe('duplicate');
    expect(rows[1].duplicateOfId).toBe(rows[0].id);
    expect(await issues('partners.csv')).toEqual([
      '2 warning country_missing',
      '2 info iban_checksum_failed',
    ]);
  });

  it('treats a row that differs only in spacing as the same record', async () => {
    partners([
      'K00001,Doppelt GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
      'K00001,Doppelt GmbH ,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
    ]);
    await land();

    const counts = await load();

    expect(counts.duplicates).toBe(1);
    expect(counts.rejected).toBe(0);
  });

  it('refuses a second row with the same number and different content, and keeps the first', async () => {
    partners([
      'K00001,Erste GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
      'K00001,Zweite GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
    ]);
    await land();

    await load();

    expect(await outcomes('partners.csv')).toEqual([
      [2, 'loaded', null],
      [3, 'rejected', 'conflicts_with_loaded_record'],
    ]);
    expect(await issues('partners.csv')).toContain(
      '3 error conflicts_with_loaded_record',
    );
    await inTenant(async (transaction) => {
      const kept = await Partner.findOne({
        where: { partnerNo: 'K00001' },
        transaction,
      });
      expect(kept?.name).toBe('Erste GmbH');
    });
  });

  it('reports the same company listed twice, on the later partner, and merges nothing', async () => {
    partners([
      'K00004,Zweimal GmbH,customer,DE,DE000000004,DE00000000000000000004,a@test.example,A,Kiel,10.02.2025',
      'K00007,Andere GmbH,customer,DE,DE000000007,DE00000000000000000007,b@test.example,B,Ulm,10.02.2025',
      'K00161,Zweimal GmbH ,customer,DE,DE000000004,DE00000000000000000004,a@test.example,A,Kiel,10.02.2025',
    ]);
    await land();

    const counts = await load();

    expect(counts.partners).toBe(3);
    expect(
      (await issues('partners.csv')).filter((line) =>
        line.includes('possible_duplicate_partner'),
      ),
    ).toEqual(['4 warning possible_duplicate_partner']);
    const [hint] = await db.sequelize.query<{ detail: object }>(
      `SELECT detail FROM issue WHERE code = 'possible_duplicate_partner'`,
      { type: QueryTypes.SELECT },
    );
    expect(hint.detail).toEqual({ sameAs: 'K00004', sharedField: 'vat_id' });
    await inTenant(async (transaction) => {
      const later = await Partner.findOne({
        where: { partnerNo: 'K00161' },
        transaction,
      });
      expect(later?.mergedIntoId).toBeNull();
    });
  });

  it('does not report companies that only share a name', async () => {
    partners([
      'K00003,Gleicher Name AG,customer,DE,DE000000003,DE00000000000000000003,a@test.example,A,Leipzig,17.03.2024',
      'K00048,Gleicher Name AG,customer,DE,DE000000048,DE00000000000000000048,b@test.example,B,Görlitz,17.03.2024',
    ]);
    await land();

    await load();

    expect(
      (await issues('partners.csv')).filter((line) =>
        line.includes('possible_duplicate_partner'),
      ),
    ).toEqual([]);
  });

  it('rejects an account or a rate it cannot read, and loads the others', async () => {
    files.write(
      'chart_of_accounts.csv',
      'account,name,type\r\n1200,Forderungen,asset\r\n12,Zu kurz,asset\r\n1800,Bank,equity\r\n3300,Verbindlichkeiten,liability\r\n',
    );
    files.write(
      'fx_rates.csv',
      'date,currency,rate\r\n2026-03-17,USD,1.0900\r\n2026-02-30,USD,1.0900\r\n2026-03-18,USD,0\r\n2026-03-19,usd,1.1\r\n',
    );
    await land();

    const counts = await load();

    expect(await outcomes('chart_of_accounts.csv')).toEqual([
      [2, 'loaded', null],
      [3, 'rejected', 'account_number_invalid'],
      [4, 'rejected', 'account_type_unknown'],
      [5, 'loaded', null],
    ]);
    expect(await outcomes('fx_rates.csv')).toEqual([
      [2, 'loaded', null],
      [3, 'rejected', 'date_invalid'],
      [4, 'rejected', 'rate_invalid'],
      [5, 'rejected', 'currency_invalid'],
    ]);
    expect(counts.accounts).toBe(2);
    expect(counts.rates).toBe(1);
  });

  it('refuses a second rate for the same day that differs, and accepts a repeat', async () => {
    files.write(
      'fx_rates.csv',
      'date,currency,rate\r\n2026-03-17,USD,1.0900\r\n17.03.2026,USD,1.09\r\n2026-03-17,USD,1.1000\r\n',
    );
    await land();

    await load();

    expect(await outcomes('fx_rates.csv')).toEqual([
      [2, 'loaded', null],
      // The same day and rate, spelled differently: a duplicate.
      [3, 'duplicate', null],
      [4, 'rejected', 'conflicts_with_loaded_record'],
    ]);
  });

  it('recognises master data that arrives again in a changed file', async () => {
    await land();
    await load();
    // The rate file again, with one known rate and one new one.
    files.write(
      'fx_rates.csv',
      'date,currency,rate\r\n2026-03-17,USD,1.0900\r\n2026-03-18,USD,1.0910\r\n',
    );
    await land();

    const counts = await load();

    expect(counts).toMatchObject({
      rows: 2,
      loaded: 1,
      duplicates: 1,
      rates: 1,
    });
    await inTenant(async (transaction) => {
      expect(await FxRate.count({ transaction })).toBe(2);
    });
  });

  it('accounts for every row: loaded, duplicate and rejected add up', async () => {
    partners([
      'K00001,Gut GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
      'K00001,Gut GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
      'bad,Schlecht,customer,DE,DE000000002,DE00000000000000000002,b@test.example,B,Ulm,01.02.2024',
    ]);
    await land();

    const counts = await load();

    expect(counts.loaded + counts.duplicates + counts.rejected).toBe(
      counts.rows,
    );
    const pending = await db.sequelize.query(
      `SELECT r.id FROM raw_record r
       JOIN source_file f ON f.id = r.source_file_id
       WHERE f.kind IN ('partners', 'chart_of_accounts', 'fx_rates')
         AND r.outcome IS NULL`,
      { type: QueryTypes.SELECT },
    );
    expect(pending).toEqual([]);
  });

  it('loads nothing at all when something unexpected fails', async () => {
    await land();
    // Make the insert of a rate fail inside the stage's transaction.
    await db.sequelize.query(
      `ALTER TABLE fx_rate ADD CONSTRAINT test_refuse_all CHECK (rate_e4 < 0) NOT VALID`,
    );

    await expect(load()).rejects.toThrow(/test_refuse_all/);

    await inTenant(async (transaction) => {
      expect(await Account.count({ transaction })).toBe(0);
      expect(await Partner.count({ transaction })).toBe(0);
      expect(await Issue.count({ transaction })).toBe(0);
    });
    expect(await outcomes('partners.csv')).toEqual([
      [2, null, null],
      [3, null, null],
    ]);
  });
});
