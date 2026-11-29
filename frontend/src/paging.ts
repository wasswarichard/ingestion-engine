/**
 * Which page of a list is shown, and how long a page is. Both live in the
 * address, so a reload or a pasted link shows the same rows.
 */
import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

/** The page lengths a reader can choose. The last is the ceiling. */
export const PAGE_SIZES = [10, 25, 50, 100]
/** The page length when the address names none. */
export const DEFAULT_PAGE_SIZE = 25

/** The page of a list that is shown. */
export interface Paging {
  /** Counted from 1. */
  page: number
  /** Rows per page; always one of `PAGE_SIZES`. */
  size: number
  /** How many rows come before this page. */
  offset: number
  setPage: (page: number) => void
  /** Changes the page length and goes back to the first page. */
  setSize: (size: number) => void
}

/**
 * Reads a whole number of at least 1 from text.
 *
 * @returns The fallback for anything else.
 */
export function positive(text: string | null, fallback: number): number {
  const value = Number(text)
  return Number.isInteger(value) && value >= 1 ? value : fallback
}

/**
 * The page and its length from the address (`page`, `size`), and functions
 * to change them. A length that is not offered falls back to the default.
 */
export function usePaging(): Paging {
  const [params, setParams] = useSearchParams()
  const wanted = positive(params.get('size'), DEFAULT_PAGE_SIZE)
  const size = PAGE_SIZES.includes(wanted) ? wanted : DEFAULT_PAGE_SIZE
  const page = positive(params.get('page'), 1)
  const change = useCallback(
    (changes: Record<string, number>) => {
      setParams((current) => {
        const next = new URLSearchParams(current)
        for (const [name, value] of Object.entries(changes)) {
          next.set(name, String(value))
        }
        return next
      })
    },
    [setParams],
  )
  return {
    page,
    size,
    offset: (page - 1) * size,
    setPage: useCallback((next: number) => change({ page: next }), [change]),
    setSize: useCallback(
      (next: number) => change({ size: next, page: 1 }),
      [change],
    ),
  }
}
