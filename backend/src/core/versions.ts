import type { SourceStatus } from './validate/invoice.js';

// Decides what a row of an invoice file is in relation to what is already
// known about that invoice: the same thing again, the first version, a
// correction, or a contradiction.

// A version of an invoice that is already stored or was just accepted.
export interface KnownVersion {
  // What identifies it to the caller (a database id, or a row reference).
  ref: string;
  contentHash: string;
  sourceStatus: SourceStatus;
}

// A row waiting to be placed.
export interface IncomingRow {
  ref: string;
  contentHash: string;
  sourceStatus: SourceStatus;
}

export type Placement =
  // The same content as a known version: nothing new.
  | { ref: string; kind: 'duplicate'; of: string }
  // A new version. `supersedes` names the version it replaces, or is null
  // for the first version of an invoice.
  | { ref: string; kind: 'version'; supersedes: string | null }
  // Different content, and no rule says which is valid.
  | { ref: string; kind: 'conflict'; with: string };

// Places the rows of ONE invoice number, given the versions already known
// for it in the order they replaced each other (the last one is current).
//
// Rules:
//   1. A row whose content equals a known version is a duplicate of it.
//   2. With nothing known, the row is the first version.
//   3. A row marked 'corrected' replaces the current version. The bank
//      confirms this reading of the export: every paid invoice that has an
//      'open' and a 'corrected' row was paid at the corrected amount
//      (docs/data-findings.md, Q1).
//   4. A row marked 'open' that differs from the current version is a
//      contradiction: nothing says which is valid, so nothing is replaced.
//
// The rows of one file are placed 'open' first, then 'corrected', each
// group in file order. The export does not order a pair consistently (the
// corrected row comes first in half of them), and a version can only name
// a predecessor that already exists.
export function placeRows(
  known: KnownVersion[],
  incoming: IncomingRow[],
): Placement[] {
  const versions = [...known];
  const ordered = [
    ...incoming.filter((row) => row.sourceStatus === 'open'),
    ...incoming.filter((row) => row.sourceStatus === 'corrected'),
  ];
  const placements = new Map<string, Placement>();

  for (const row of ordered) {
    const same = versions.find(
      (version) => version.contentHash === row.contentHash,
    );
    const current = versions.at(-1);
    if (same !== undefined) {
      placements.set(row.ref, {
        ref: row.ref,
        kind: 'duplicate',
        of: same.ref,
      });
    } else if (current === undefined) {
      placements.set(row.ref, {
        ref: row.ref,
        kind: 'version',
        supersedes: null,
      });
      versions.push(row);
    } else if (row.sourceStatus === 'corrected') {
      placements.set(row.ref, {
        ref: row.ref,
        kind: 'version',
        supersedes: current.ref,
      });
      versions.push(row);
    } else {
      placements.set(row.ref, {
        ref: row.ref,
        kind: 'conflict',
        with: current.ref,
      });
    }
  }
  // In the order the rows were placed: a version always comes before the
  // version that replaces it.
  return [...placements.values()];
}
