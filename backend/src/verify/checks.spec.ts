import { compareSnapshots } from './checks.js';

describe('compareSnapshots', () => {
  it('passes when nothing changed', () => {
    expect(
      compareSnapshots(
        'invoice=3:aa partner=2:bb',
        'invoice=3:aa partner=2:bb',
      ),
    ).toEqual({
      name: 'Loading everything a second time changes nothing',
      ok: true,
      detail: 'every table has the same rows with the same content',
    });
  });

  it('names the table that gained a row', () => {
    expect(
      compareSnapshots(
        'invoice=3:aa partner=2:bb',
        'invoice=4:cc partner=2:bb',
      ),
    ).toEqual({
      name: 'Loading everything a second time changes nothing',
      ok: false,
      detail: 'changed: invoice (3 rows before, 4 after)',
    });
  });

  it('names a table whose rows changed in place', () => {
    expect(
      compareSnapshots(
        'decision=1:aa invoice=3:bb',
        'decision=1:zz invoice=3:bb',
      ).detail,
    ).toBe('changed: decision (1 rows before, 1 after)');
  });

  it('names a table that was not there before', () => {
    expect(
      compareSnapshots('invoice=3:aa', 'invoice=3:aa issue=1:cc').detail,
    ).toBe('changed: issue (0 rows before, 1 after)');
  });
});
