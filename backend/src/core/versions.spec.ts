import { placeRows, type IncomingRow, type KnownVersion } from './versions.js';

const open = (ref: string, contentHash: string): IncomingRow => ({
  ref,
  contentHash,
  sourceStatus: 'open',
});
const corrected = (ref: string, contentHash: string): IncomingRow => ({
  ref,
  contentHash,
  sourceStatus: 'corrected',
});
const known = (
  ref: string,
  contentHash: string,
  status: 'open' | 'corrected',
): KnownVersion => ({
  ref,
  contentHash,
  sourceStatus: status,
});

describe('placeRows', () => {
  it('makes a single row the first version', () => {
    expect(placeRows([], [open('r1', 'A')])).toEqual([
      { ref: 'r1', kind: 'version', supersedes: null },
    ]);
  });

  it('makes a repeated row a duplicate of the first', () => {
    expect(placeRows([], [open('r1', 'A'), open('r2', 'A')])).toEqual([
      { ref: 'r1', kind: 'version', supersedes: null },
      { ref: 'r2', kind: 'duplicate', of: 'r1' },
    ]);
  });

  it('lets a corrected row replace the open one that precedes it', () => {
    expect(placeRows([], [open('r1', 'A'), corrected('r2', 'B')])).toEqual([
      { ref: 'r1', kind: 'version', supersedes: null },
      { ref: 'r2', kind: 'version', supersedes: 'r1' },
    ]);
  });

  it('gives the same result when the corrected row comes first in the file', () => {
    expect(placeRows([], [corrected('r1', 'B'), open('r2', 'A')])).toEqual([
      { ref: 'r2', kind: 'version', supersedes: null },
      { ref: 'r1', kind: 'version', supersedes: 'r2' },
    ]);
  });

  it('makes a corrected row on its own the first version', () => {
    expect(placeRows([], [corrected('r1', 'B')])).toEqual([
      { ref: 'r1', kind: 'version', supersedes: null },
    ]);
  });

  it('recognises a row of a later export that repeats the current version', () => {
    expect(placeRows([known('v1', 'A', 'open')], [open('r1', 'A')])).toEqual([
      { ref: 'r1', kind: 'duplicate', of: 'v1' },
    ]);
  });

  it('recognises a row that repeats a version already replaced', () => {
    const versions = [known('v1', 'A', 'open'), known('v2', 'B', 'corrected')];

    expect(placeRows(versions, [open('r1', 'A')])).toEqual([
      { ref: 'r1', kind: 'duplicate', of: 'v1' },
    ]);
  });

  it('lets a correction from a later export replace the current version', () => {
    expect(
      placeRows([known('v1', 'A', 'open')], [corrected('r1', 'B')]),
    ).toEqual([{ ref: 'r1', kind: 'version', supersedes: 'v1' }]);
  });

  it('lets a second correction replace the first', () => {
    const versions = [known('v1', 'A', 'open'), known('v2', 'B', 'corrected')];

    expect(placeRows(versions, [corrected('r1', 'C')])).toEqual([
      { ref: 'r1', kind: 'version', supersedes: 'v2' },
    ]);
  });

  it('chains two corrections of one file in file order', () => {
    expect(
      placeRows(
        [],
        [corrected('r1', 'B'), open('r2', 'A'), corrected('r3', 'C')],
      ),
    ).toEqual([
      { ref: 'r2', kind: 'version', supersedes: null },
      { ref: 'r1', kind: 'version', supersedes: 'r2' },
      { ref: 'r3', kind: 'version', supersedes: 'r1' },
    ]);
  });

  it('does not let a differing open row replace anything', () => {
    expect(placeRows([known('v1', 'A', 'open')], [open('r1', 'B')])).toEqual([
      { ref: 'r1', kind: 'conflict', with: 'v1' },
    ]);
    expect(
      placeRows(
        [known('v1', 'A', 'open'), known('v2', 'B', 'corrected')],
        [open('r1', 'C')],
      ),
    ).toEqual([{ ref: 'r1', kind: 'conflict', with: 'v2' }]);
  });

  it('treats two differing open rows of one file as a contradiction', () => {
    expect(placeRows([], [open('r1', 'A'), open('r2', 'B')])).toEqual([
      { ref: 'r1', kind: 'version', supersedes: null },
      { ref: 'r2', kind: 'conflict', with: 'r1' },
    ]);
  });

  it('still lets a correction through after a contradiction', () => {
    expect(
      placeRows([], [open('r1', 'A'), open('r2', 'B'), corrected('r3', 'C')]),
    ).toEqual([
      { ref: 'r1', kind: 'version', supersedes: null },
      { ref: 'r2', kind: 'conflict', with: 'r1' },
      { ref: 'r3', kind: 'version', supersedes: 'r1' },
    ]);
  });

  it('returns nothing for no rows and does not touch what it was given', () => {
    const versions = [known('v1', 'A', 'open')];

    expect(placeRows(versions, [])).toEqual([]);
    placeRows(versions, [corrected('r1', 'B')]);
    expect(versions).toHaveLength(1);
  });
});
