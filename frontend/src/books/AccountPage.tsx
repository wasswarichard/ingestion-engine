/**
 * One account: every line booked on it, a page at a time, each with the
 * invoice or bank transaction that caused it and the file and line that
 * came from. This is the path from a total to its source.
 */
import { Stack, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import type { Role } from '../api/client.ts'
import { DataTable } from '../components/ui/DataTable.tsx'
import { NoDataFound } from '../components/ui/NoDataFound.tsx'
import { QueryPanel } from '../components/ui/QueryPanel.tsx'
import { TablePagination } from '../components/ui/TablePagination.tsx'
import { ViewLink } from '../components/ui/ViewLink.tsx'
import { amount } from '../labels.ts'
import { usePaging } from '../paging.ts'
import { trialBalanceOptions } from '../queries/books.options.ts'
import { accountTraceOptions } from '../queries/lineage.options.ts'

/** The lines of the account named in the address. */
export function AccountPage({ role }: { role: Role }) {
  const { number = '' } = useParams()
  const paging = usePaging()
  const trace = useQuery(
    accountTraceOptions(role, number, {
      limit: paging.size,
      offset: paging.offset,
    }),
  )
  // Already in the cache when the reader came from the books.
  const account = useQuery(trialBalanceOptions(role)).data?.accounts.find(
    (candidate) => candidate.number === number,
  )
  return (
    <Stack gap="lg">
      <ViewLink to="/books">Back to the books</ViewLink>
      <QueryPanel
        title={`Account ${number}${account === undefined ? '' : ` ${account.name}`}`}
        query={trace}
        loading="Reading the lines…"
      >
        {(data) =>
          data.total === 0 ? (
            <NoDataFound primaryText="Nothing is booked on this account." />
          ) : (
            <>
              {account !== undefined && (
                <Text c="dimmed">
                  Balance {amount(account.balanceCents)} EUR, from the lines
                  below.
                </Text>
              )}
              <DataTable
                caption="Lines, each with what caused it and where it was read"
                columns={['Date', 'Caused by', 'Rule', 'Source', 'Debit', 'Credit']}
                textColumns={4}
                rows={data.lines.map((line, index) => ({
                  key: `${paging.offset + index}`,
                  cells: [
                    line.entryDate,
                    line.subjectKind === 'invoice' ? (
                      <ViewLink to={`/invoices/${encodeURIComponent(line.subject)}`}>
                        {line.subject}
                      </ViewLink>
                    ) : (
                      `Bank transaction ${line.subject}`
                    ),
                    line.rule,
                    `${line.source.file}:${line.source.line}`,
                    line.debitCents === 0 ? '' : amount(line.debitCents),
                    line.creditCents === 0 ? '' : amount(line.creditCents),
                  ],
                }))}
              />
              <TablePagination total={data.total} paging={paging} />
            </>
          )
        }
      </QueryPanel>
    </Stack>
  )
}
