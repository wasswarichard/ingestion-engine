/**
 * Places the rows of one invoice number against the versions already known:
 * a repeat, a new version or a contradiction. A pure business rule used by
 * the Resolve stage: no NestJS, no database.
 */

import type { SourceStatus } from './validate/invoice.js';

/** A version of an invoice that is already stored. */
export interface KnownVersion {
  /** Identifies the stored version; this file only passes it on. */
  ref: string;
  /** Hash of the normalised content: equal means the same invoice data. */
  contentHash: string;
  sourceStatus: SourceStatus;
}

/** A row of the same invoice number that has arrived and is not placed yet. */
export interface IncomingRow {
  /** Identifies the row; it comes back on the row's placement. */
  ref: string;
  /** Hash of the normalised content: equal means the same invoice data. */
  contentHash: string;
  sourceStatus: SourceStatus;
}

/**
 * Where an arriving invoice row belongs.
 *
 * - `duplicate`: it repeats the version `of`.
 * - `version`: it is a new version and replaces the version `supersedes`,
 *   which is null for the first version of an invoice.
 * - `conflict`: it contradicts the current version `with`; nothing is
 *   replaced.
 */
export type Placement =
  | { ref: string; kind: 'duplicate'; of: string }
  | { ref: string; kind: 'version'; supersedes: string | null }
  | { ref: string; kind: 'conflict'; with: string };

/**
 * Decides which rows of one invoice number are repeats, which are new
 * versions and which contradict the current version.
 *
 * A row with the content of any known version is a duplicate. A differing
 * row is the first version when none is known yet. After that a 'corrected'
 * row replaces the current version, and a differing 'open' row is a
 * conflict that replaces nothing. 'open' rows are placed before 'corrected'
 * ones, because the export does not order a pair.
 *
 * @param known Versions already stored, oldest first: the last one is the
 *   current version.
 * @param incoming Rows of the same invoice number that arrived together.
 * @returns One placement per incoming `ref`, 'open' rows first.
 */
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
