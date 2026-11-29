import { detectDelimiter, parseCsv, type CsvTable } from './csv.js';

function table(text: string): CsvTable {
  const result = parseCsv(text);
  if (!result.ok) {
    throw new Error(`expected a table, got ${result.reason}`);
  }
  return result.table;
}

describe('detectDelimiter', () => {
  it.each([
    ['Rechnungsnr;Partnernr;Datum', ';'],
    ['partner_no,name,type', ','],
    ['date,currency,rate', ','],
    // A name containing the other character does not change the answer.
    ['a;b,c;d', ';'],
    ['a,b;c,d', ','],
    // One column, or a tie: comma, the more common default.
    ['single', ','],
    ['a;b,c', ','],
  ])('%s is separated by %s', (header, expected) => {
    expect(detectDelimiter(header)).toBe(expected);
  });
});

describe('parseCsv', () => {
  it('reads a semicolon file with Windows line endings', () => {
    const result = table('nr;amount\r\nRE-1;7.912,86\r\nRE-2;0,00\r\n');

    expect(result).toEqual({
      delimiter: ';',
      header: ['nr', 'amount'],
      rows: [
        {
          lineNo: 2,
          raw: 'RE-1;7.912,86',
          values: { nr: 'RE-1', amount: '7.912,86' },
        },
        { lineNo: 3, raw: 'RE-2;0,00', values: { nr: 'RE-2', amount: '0,00' } },
      ],
    });
  });

  it('reads a comma file with Unix line endings', () => {
    const result = table('date,currency,rate\n2026-01-01,USD,1.0889\n');

    expect(result.delimiter).toBe(',');
    expect(result.rows).toEqual([
      {
        lineNo: 2,
        raw: '2026-01-01,USD,1.0889',
        values: { date: '2026-01-01', currency: 'USD', rate: '1.0889' },
      },
    ]);
  });

  it('reads the last row when the file does not end with a line break', () => {
    const result = table('a;b\r\n1;2');

    expect(result.rows).toEqual([
      { lineNo: 2, raw: '1;2', values: { a: '1', b: '2' } },
    ]);
  });

  it('keeps a separator inside quotes as part of the value', () => {
    const result = table('nr,name\r\nK1,"Meyer, Schulz KG"\r\n');

    expect(result.rows[0].values).toEqual({
      nr: 'K1',
      name: 'Meyer, Schulz KG',
    });
    expect(result.rows[0].raw).toBe('K1,"Meyer, Schulz KG"');
  });

  it('keeps a doubled quote inside quotes as one quote', () => {
    const result = table('nr,name\r\nK1,"Werkzeug ""Profi"""\r\n');

    expect(result.rows[0].values).toEqual({
      nr: 'K1',
      name: 'Werkzeug "Profi"',
    });
  });

  it('keeps empty values and surrounding spaces as they are', () => {
    const result = table('a;b;c\r\n1;;3 \r\n');

    expect(result.rows[0].values).toEqual({ a: '1', b: '', c: '3 ' });
  });

  it('trims the column names', () => {
    const result = table(' a ; b \r\n1;2\r\n');

    expect(result.header).toEqual(['a', 'b']);
    expect(result.rows[0].values).toEqual({ a: '1', b: '2' });
  });

  it('returns a row with too few fields without values, and goes on', () => {
    const result = table('a;b;c\r\n1;2;3\r\n4;5\r\n6;7;8\r\n');

    expect(result.rows.map((row) => [row.lineNo, row.values === null])).toEqual(
      [
        [2, false],
        [3, true],
        [4, false],
      ],
    );
    expect(result.rows[1].raw).toBe('4;5');
  });

  it('returns a row with too many fields without values', () => {
    const result = table('a;b\r\n1;2;3\r\n');

    expect(result.rows).toEqual([{ lineNo: 2, raw: '1;2;3', values: null }]);
  });

  it('skips an empty line but still counts it', () => {
    const result = table('a;b\r\n1;2\r\n\r\n3;4\r\n');

    expect(result.rows.map((row) => row.lineNo)).toEqual([2, 4]);
  });

  it('skips a line of spaces only but still counts it', () => {
    const result = table('a;b\r\n1;2\r\n   \r\n3;4\r\n');

    expect(result.rows.map((row) => row.lineNo)).toEqual([2, 4]);
  });

  it('counts the lines of a value that spans several lines', () => {
    const result = table('a;b\r\n1;"first\r\nsecond"\r\n3;4\r\n');

    expect(result.rows).toEqual([
      {
        lineNo: 2,
        raw: '1;"first\r\nsecond"',
        values: { a: '1', b: 'first\r\nsecond' },
      },
      { lineNo: 4, raw: '3;4', values: { a: '3', b: '4' } },
    ]);
  });

  it('counts the lines of a header that spans several lines', () => {
    const result = table('a;"b\nb"\n1;2\n');

    expect(result.header).toEqual(['a', 'b\nb']);
    expect(result.rows[0].lineNo).toBe(3);
  });

  it('returns no rows for a file that has only a header', () => {
    expect(table('a;b\r\n').rows).toEqual([]);
  });

  it.each([[''], ['\r\n'], ['   \r\na;b\r\n']])(
    'refuses a file without a header line: %j',
    (text) => {
      expect(parseCsv(text)).toEqual({
        ok: false,
        reason: 'empty_file',
        detail: 'no header line',
      });
    },
  );

  it('refuses a header in which a column name appears twice, without quoting it', () => {
    const result = parseCsv('account,name, account \r\n1200,Bank,1200\r\n');

    expect(result).toEqual({
      ok: false,
      reason: 'duplicate_column',
      detail: 'column 3 has the same name as column 1',
    });
  });

  it('refuses a file that cannot be split into rows at all', () => {
    const result = parseCsv('a;b\r\n1;"never closed\r\n');

    expect(result).toMatchObject({ ok: false, reason: 'unreadable' });
    expect(result.ok ? '' : result.detail).toContain('Quote');
  });
});
