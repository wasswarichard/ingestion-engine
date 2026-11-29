/** How the path of a number is fetched: an account's lines, an invoice. */
import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { callApi, type Role } from '../api/client.ts'
import { accountTraceSchema, invoiceTraceSchema } from '../schemas/lineage.ts'
import { queryKeys } from './queryKeys.ts'

/**
 * One page of the lines booked on an account. While another page is on its
 * way the present one stays on screen.
 */
export const accountTraceOptions = (
  role: Role,
  number: string,
  page: { limit: number; offset: number },
) =>
  queryOptions({
    queryKey: queryKeys.lineage.account(role, number, page),
    queryFn: () =>
      callApi(
        `/lineage/accounts/${encodeURIComponent(number)}?limit=${page.limit}&offset=${page.offset}`,
        role,
        { schema: accountTraceSchema },
      ),
    retry: false,
    placeholderData: keepPreviousData,
  })

/** One invoice from its rows in the export to its bookings and payments. */
export const invoiceTraceOptions = (role: Role, invoiceNo: string) =>
  queryOptions({
    queryKey: queryKeys.lineage.invoice(role, invoiceNo),
    queryFn: () =>
      callApi(`/lineage/invoices/${encodeURIComponent(invoiceNo)}`, role, {
        schema: invoiceTraceSchema,
      }),
    retry: false,
  })
