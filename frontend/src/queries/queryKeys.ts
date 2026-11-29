/**
 * The key of every query, in one place. A key is never written as an array
 * in a hook or a component: a refetch after a change can then not miss a
 * query because its key was spelt differently.
 *
 * Keys are hierarchical. Invalidating `queryKeys.loads.all` refetches every
 * query whose key starts with it.
 */
import type { Role } from '../api/client.ts'

const LOADS = ['loads'] as const
const QUALITY = ['quality'] as const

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
}
