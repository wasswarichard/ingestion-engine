/** How the quality summary is fetched. */
import { queryOptions } from '@tanstack/react-query'
import { callApi, type Role } from '../api/client.ts'
import { qualitySchema } from '../schemas/quality.ts'
import { queryKeys } from './queryKeys.ts'

/** The counts of what was loaded, booked and left waiting. */
export const qualityOptions = (role: Role) =>
  queryOptions({
    queryKey: queryKeys.quality.summary(role),
    queryFn: () => callApi('/quality', role, { schema: qualitySchema }),
    retry: false,
  })
