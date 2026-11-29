import { finding, rejected, text } from './issue.js';

describe('text', () => {
  it.each([
    [{ a: 'x' }, 'x'],
    [{ a: '  x  ' }, 'x'],
    [{ a: 'x y' }, 'x y'],
  ])('reads %j as %s', (fields, expected) => {
    expect(text(fields, 'a')).toBe(expected);
  });

  it.each([
    [{ a: '' }],
    [{ a: '   ' }],
    [{}],
    [{ a: null }],
    [{ a: 7 }],
    [{ a: ['x'] }],
  ])('reads %j as nothing', (fields) => {
    expect(text(fields, 'a')).toBeNull();
  });
});

describe('finding', () => {
  it('has no detail unless given', () => {
    expect(finding('info', 'code')).toEqual({
      code: 'code',
      severity: 'info',
      detail: {},
    });
  });
});

describe('rejected', () => {
  it('is an error finding that names the field', () => {
    expect(rejected('name_missing', 'name')).toEqual({
      ok: false,
      reason: 'name_missing',
      findings: [
        { code: 'name_missing', severity: 'error', detail: { field: 'name' } },
      ],
    });
  });
});
