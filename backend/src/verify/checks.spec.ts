import { compareSnapshots } from './checks.js';

describe('compareSnapshots', () => {
  it('passes when nothing changed', () => {
    expect(compareSnapshots('invoice=3', 'invoice=3')).toEqual({
      name: 'Loading everything a second time changes nothing',
      ok: true,
      detail:
        'every table has the same number of rows, and the journal the same totals',
    });
  });

  it('fails and shows both states when something changed', () => {
    expect(compareSnapshots('invoice=3', 'invoice=4')).toEqual({
      name: 'Loading everything a second time changes nothing',
      ok: false,
      detail: 'before: invoice=3; after: invoice=4',
    });
  });
});
