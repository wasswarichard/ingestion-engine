import { splitBankJson, type BankRecord } from './bank-json.js';

function records(text: string): BankRecord[] {
  const result = splitBankJson(text);
  if (!result.ok) {
    throw new Error(`expected records, got ${result.reason}: ${result.detail}`);
  }
  return result.records;
}

// The layout of the real file: one field per line, one-space indentation.
const STATEMENT = [
  '{',
  ' "account_iban": "XX00",',
  ' "currency": "EUR",',
  ' "transactions": [',
  '  {',
  '   "id": "TX1",',
  '   "amount": "10.00"',
  '  },',
  '  {',
  '   "id": "TX2",',
  '   "amount": "-5.00"',
  '  }',
  ' ]',
  '}',
].join('\n');

describe('splitBankJson', () => {
  it('returns each transaction with the line it starts on and its own text', () => {
    expect(records(STATEMENT)).toEqual([
      {
        lineNo: 5,
        raw: '{\n   "id": "TX1",\n   "amount": "10.00"\n  }',
        fields: { id: 'TX1', amount: '10.00' },
      },
      {
        lineNo: 9,
        raw: '{\n   "id": "TX2",\n   "amount": "-5.00"\n  }',
        fields: { id: 'TX2', amount: '-5.00' },
      },
    ]);
  });

  it('gives text that parses to the same transaction', () => {
    const parsed = records(STATEMENT).map((record) => JSON.parse(record.raw));

    expect(parsed).toEqual([
      { id: 'TX1', amount: '10.00' },
      { id: 'TX2', amount: '-5.00' },
    ]);
  });

  it('counts lines the same way with Windows line endings', () => {
    const windows = STATEMENT.replaceAll('\n', '\r\n');

    expect(records(windows).map((record) => record.lineNo)).toEqual([5, 9]);
  });

  it('reads a statement written on a single line', () => {
    const text = '{"transactions":[{"id":"A"},{"id":"B"}]}';

    expect(records(text)).toEqual([
      { lineNo: 1, raw: '{"id":"A"}', fields: { id: 'A' } },
      { lineNo: 1, raw: '{"id":"B"}', fields: { id: 'B' } },
    ]);
  });

  it('returns nothing for a statement without transactions', () => {
    expect(records('{"transactions": []}')).toEqual([]);
  });

  it('is not confused by braces, brackets and quotes inside a text', () => {
    const text = JSON.stringify(
      {
        transactions: [
          { id: 'A', reference: 'pay } ] { [ "now"' },
          { id: 'B', reference: 'ends with a backslash \\' },
        ],
      },
      null,
      1,
    );

    const result = records(text);

    expect(result).toHaveLength(2);
    expect(JSON.parse(result[0].raw).reference).toBe('pay } ] { [ "now"');
    expect(JSON.parse(result[1].raw).reference).toBe(
      'ends with a backslash \\',
    );
  });

  it('reads on past an escaped quote that is followed by a brace', () => {
    const text =
      '{"transactions":[{"id":"A","reference":"say \\" } ]"},{"id":"B"}]}';

    expect(records(text)).toEqual([
      {
        lineNo: 1,
        raw: '{"id":"A","reference":"say \\" } ]"}',
        fields: { id: 'A', reference: 'say " } ]' },
      },
      { lineNo: 1, raw: '{"id":"B"}', fields: { id: 'B' } },
    ]);
  });

  it('keeps counting lines after a text that contains a line break', () => {
    const text =
      '{"transactions":[\n{"id":"A","reference":"a\\nb"},\n{"id":"B"}]}';

    expect(records(text).map((record) => record.lineNo)).toEqual([2, 3]);
  });

  it('keeps objects and lists inside a transaction as part of it', () => {
    const text = JSON.stringify(
      {
        transactions: [
          {
            id: 'A',
            tags: ['x', 'y'],
            meta: { nested: { deep: [1, { z: 2 }] } },
          },
          { id: 'B' },
        ],
      },
      null,
      1,
    );

    const result = records(text);

    expect(result).toHaveLength(2);
    expect(JSON.parse(result[0].raw)).toEqual({
      id: 'A',
      tags: ['x', 'y'],
      meta: { nested: { deep: [1, { z: 2 }] } },
    });
  });

  it('finds the list wherever it stands among the other fields', () => {
    const text =
      '{"transactions": [\n {"id": "A"}\n],\n "currency": "EUR", "extra": [{"id": "not one"}]}';

    expect(records(text)).toEqual([
      { lineNo: 2, raw: '{"id": "A"}', fields: { id: 'A' } },
    ]);
  });

  it('is not misled by the word transactions inside a value or a nested object', () => {
    const text = JSON.stringify(
      {
        note: '"transactions": [',
        other: { transactions: [{ id: 'nested, not ours' }] },
        transactions: [{ id: 'A' }],
      },
      null,
      1,
    );

    const result = records(text);

    expect(result).toHaveLength(1);
    expect(JSON.parse(result[0].raw)).toEqual({ id: 'A' });
  });

  it.each([
    // JSON.parse keeps the last of two equal keys. With lists of different
    // length the count used to give it away; with the same length it did
    // not, and the first list was read while the parser meant the second.
    [
      '{"transactions": [{"id": "A"}], "transactions": [{"id": "B"}, {"id": "C"}]}',
    ],
    ['{"transactions": [{"id": "A"}], "transactions": [{"id": "B"}]}'],
  ])('refuses a statement in which the list appears twice', (text) => {
    expect(splitBankJson(text)).toEqual({
      ok: false,
      reason: 'unexpected_shape',
      detail: 'the list "transactions" appears more than once',
    });
  });

  it('refuses a statement whose list is named with an escape the walk does not read', () => {
    // The parser reads the key as "transactions"; the text says it otherwise.
    const text = '{"\\u0074ransactions": [{"id": "A"}]}';

    expect(splitBankJson(text)).toEqual({
      ok: false,
      reason: 'unexpected_shape',
      detail: 'the list "transactions" could not be found in the text',
    });
  });

  it.each([
    ['', 'not_json'],
    ['not json at all', 'not_json'],
    ['{"transactions": [{"id": "A"}', 'not_json'],
    ['{"transactions": [{"id": "A"},]}', 'not_json'],
  ])('refuses %j as %s', (text, reason) => {
    expect(splitBankJson(text)).toMatchObject({ ok: false, reason });
  });

  it('says that a file is not JSON without repeating any of its text', () => {
    expect(splitBankJson('Erika Muster owes nothing')).toEqual({
      ok: false,
      reason: 'not_json',
      detail: 'it is not valid JSON',
    });
  });

  it.each([
    ['null'],
    ['42'],
    ['"text"'],
    ['[]'],
    ['[{"id": "A"}]'],
    ['{}'],
    ['{"transactions": null}'],
    ['{"transactions": {"id": "A"}}'],
    ['{"transactions": ["A"]}'],
    ['{"transactions": [null]}'],
    ['{"transactions": [[{"id": "A"}]]}'],
    ['{"transactions": [{"id": "A"}, 7]}'],
  ])(
    'refuses %s, which is not a statement with a list of transactions',
    (text) => {
      expect(splitBankJson(text)).toEqual({
        ok: false,
        reason: 'unexpected_shape',
        detail: 'expected an object with a list "transactions" of objects',
      });
    },
  );
});
