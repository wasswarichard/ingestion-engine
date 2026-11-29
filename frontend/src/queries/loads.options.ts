/**
 * How the loads are fetched and started: the query options and the
 * mutation the screens use, so no screen writes its own.
 */
import { queryOptions } from '@tanstack/react-query'
import { callApi, type Role } from '../api/client.ts'
import { loadsSchema, startedLoadSchema, type Load } from '../schemas/loads.ts'
import { queryKeys } from './queryKeys.ts'

/** How often a load in progress is looked at again, in milliseconds. */
export const POLL_MS = 1500

/** True while a load waits in the queue or runs. */
export const inProgress = (load: Load) =>
  load.queued || load.status === 'running'

/**
 * The list of loads. While one is in progress it is asked again every
 * `POLL_MS`; otherwise only when something invalidates it.
 */
export const loadsOptions = (role: Role) =>
  queryOptions({
    queryKey: queryKeys.loads.list(role),
    queryFn: () => callApi('/loads', role, { schema: loadsSchema }),
    retry: false,
    refetchInterval: (query) =>
      (query.state.data ?? []).some(inProgress) ? POLL_MS : false,
  })

/** Queues the load of one batch. */
export const startLoad = (role: Role, batch: string) =>
  callApi('/loads', role, { schema: startedLoadSchema, body: { batch } })
