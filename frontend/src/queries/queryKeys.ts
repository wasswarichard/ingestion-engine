/**
 * The key of every query, in one place. A key is never written as an array
 * in a hook or a component: a refetch after a change can then not miss a
 * query because its key was spelt differently.
 *
 * Keys are hierarchical. Invalidating `queryKeys.loads.all` refetches every
 * query whose key starts with it. Every key carries the role: what one
 * role may see is never served to the other from the cache.
 */
import type { Role } from '../api/client.ts'

const LOADS = ['loads'] as const
const QUALITY = ['quality'] as const
const BOOKS = ['books'] as const
const LINEAGE = ['lineage'] as const
const DECISIONS = ['decisions'] as const

export const queryKeys = {
  loads: {
    /** Every query about loads. */
    all: LOADS,
    /** The list of loads, as one role sees it. */
    list: (role: Role) => [...LOADS, role] as const,
  },
  quality: {
    /** Every query about the quality of the result. */
    all: QUALITY,
    /** The summary, as one role sees it. */
    summary: (role: Role) => [...QUALITY, role] as const,
  },
  books: {
    /** Every query about the books. */
    all: BOOKS,
    trialBalance: (role: Role) => [...BOOKS, 'trial-balance', role] as const,
    /** One page of the open items of one side, as of one day. */
    openItems: <T extends object>(role: Role, page: T) =>
      [...BOOKS, 'open-items', role, page] as const,
  },
  decisions: {
    /** Every query about the finance lead's questions. */
    all: DECISIONS,
    /** One page of the queue. */
    list: <T extends object>(role: Role, request: T) =>
      [...DECISIONS, 'list', role, request] as const,
    /** One question with its history. */
    detail: (role: Role, id: string) =>
      [...DECISIONS, 'detail', role, id] as const,
  },
  lineage: {
    /** Every query that follows a number to its source. */
    all: LINEAGE,
    /** One page of the lines of one account. */
    account: <T extends object>(role: Role, number: string, page: T) =>
      [...LINEAGE, 'account', role, number, page] as const,
    invoice: (role: Role, invoiceNo: string) =>
      [...LINEAGE, 'invoice', role, invoiceNo] as const,
  },
}
