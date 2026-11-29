/** How the books are fetched: the trial balance and the open items. */
import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { callApi, type Role } from '../api/client.ts'
import { openItemsSchema, trialBalanceSchema } from '../schemas/books.ts'
import { queryKeys } from './queryKeys.ts'

/** The balance of every account of the chart. */
export const trialBalanceOptions = (role: Role) =>
  queryOptions({
    queryKey: queryKeys.books.trialBalance(role),
    queryFn: () =>
      callApi('/books/trial-balance', role, { schema: trialBalanceSchema }),
    retry: false,
  })

/** Which open items a screen asks for. */
export interface OpenItemsRequest {
  side: 'receivable' | 'payable'
  /** The day ages are counted to; the API's own default without it. */
  asOf: string | null
  limit: number
  offset: number
}

/**
 * One page of the open items of one side, with the totals of both. While
 * another page is on its way the present one stays on screen.
 */
export const openItemsOptions = (role: Role, request: OpenItemsRequest) =>
  queryOptions({
    queryKey: queryKeys.books.openItems(role, request),
    queryFn: () => {
      const query = new URLSearchParams({
        side: request.side,
        limit: String(request.limit),
        offset: String(request.offset),
      })
      if (request.asOf !== null) {
        query.set('asOf', request.asOf)
      }
      return callApi(`/books/open-items?${query.toString()}`, role, {
        schema: openItemsSchema,
      })
    },
    retry: false,
    placeholderData: keepPreviousData,
  })
