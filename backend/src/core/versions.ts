import type { SourceStatus } from './validate/invoice.js';

export interface KnownVersion {
  ref: string;
  contentHash: string;
  sourceStatus: SourceStatus;
}

export interface IncomingRow {
  ref: string;
  contentHash: string;
  sourceStatus: SourceStatus;
}

export type Placement =
  | { ref: string; kind: 'duplicate'; of: string }
  // `supersedes` is null for the first version of an invoice.
  | { ref: string; kind: 'version'; supersedes: string | null }
  | { ref: string; kind: 'conflict'; with: string };

// Same content as a known version: duplicate. 'corrected': replaces the
// current version. A differing 'open' row: a contradiction, nothing replaced.
// 'open' rows are placed first: the export does not order a pair.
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
  return [...placements.values()];
}
