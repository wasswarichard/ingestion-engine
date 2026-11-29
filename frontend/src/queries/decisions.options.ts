/**
 * How the finance lead's questions are fetched, previewed and answered.
 */
import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { callApi, type Role } from '../api/client.ts'
import {
  decisionDetailSchema,
  decisionListSchema,
  effectSchema,
  type Choice,
} from '../schemas/decisions.ts'
import { queryKeys } from './queryKeys.ts'

/** Which questions a screen asks for. */
export interface DecisionsRequest {
  /** Only the open or only the answered ones; all with null. */
  status: 'open' | 'decided' | null
  limit: number
  offset: number
}

/** One page of the queue, open questions first. */
export const decisionsOptions = (role: Role, request: DecisionsRequest) =>
  queryOptions({
    queryKey: queryKeys.decisions.list(role, request),
    queryFn: () => {
      const query = new URLSearchParams({
        limit: String(request.limit),
        offset: String(request.offset),
      })
      if (request.status !== null) {
        query.set('status', request.status)
      }
      return callApi(`/decisions?${query.toString()}`, role, {
        schema: decisionListSchema,
      })
    },
    retry: false,
    placeholderData: keepPreviousData,
  })

/** One question with its history and what can be answered. */
export const decisionOptions = (role: Role, id: string) =>
  queryOptions({
    queryKey: queryKeys.decisions.detail(role, id),
    queryFn: () =>
      callApi(`/decisions/${encodeURIComponent(id)}`, role, {
        schema: decisionDetailSchema,
      }),
    retry: false,
  })

/** Asks what an answer would do, without giving it. */
export const previewAnswer = (role: Role, id: string, choice: Choice) =>
  callApi(`/decisions/${encodeURIComponent(id)}/preview`, role, {
    schema: effectSchema,
    body: { choice },
  })

/** Gives the answer; the server books what it unlocks. */
export const giveAnswer = (role: Role, id: string, choice: Choice) =>
  callApi(`/decisions/${encodeURIComponent(id)}/answer`, role, {
    schema: effectSchema,
    body: { choice },
  })
