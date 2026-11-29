/**
 * The open items: who owes the company and whom it owes, by age, and the
 * items themselves a page at a time. Each invoice leads on to its path.
 */
import { Group, SegmentedControl, Stack, Text, TextInput } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import type { Role } from '../api/client.ts'
import { DataTable } from '../components/ui/DataTable.tsx'
import { NoDataFound } from '../components/ui/NoDataFound.tsx'
import { QueryPanel } from '../components/ui/QueryPanel.tsx'
import { TablePagination } from '../components/ui/TablePagination.tsx'
import { ViewLink } from '../components/ui/ViewLink.tsx'
import { amount, bucketLabel, BUCKET_ORDER, count } from '../labels.ts'
import { usePaging } from '../paging.ts'
import { openItemsOptions } from '../queries/books.options.ts'
import type { OpenItems } from '../schemas/books.ts'

const SIDES = [
  { value: 'receivable', label: 'They owe us' },
  { value: 'payable', label: 'We owe them' },
]

const DAY = /^\d{4}-\d{2}-\d{2}$/

function Ageing({ data }: { data: OpenItems }) {
  return (
    <DataTable
      caption={`Open amounts by age, in EUR, as of ${data.asOf}`}
      columns={['Overdue', 'They owe us', 'We owe them']}
      minWidth="17rem"
      rows={BUCKET_ORDER.map((bucket) => ({
        key: bucket,
        cells: [
          bucketLabel(bucket),
          amount(data.receivables.byBucket[bucket] ?? 0),
          amount(data.payables.byBucket[bucket] ?? 0),
        ],
      }))}
      footer={[
        'Total',
        amount(data.receivables.totalCents),
        amount(data.payables.totalCents),
      ]}
    />
  )
}

/** The open items, for both roles. */
export function OpenItemsPage({ role }: { role: Role }) {
  const [params, setParams] = useSearchParams()
  const paging = usePaging()
  const side = params.get('side') === 'payable' ? 'payable' : 'receivable'
  const wanted = params.get('asOf')
  const asOf = wanted !== null && DAY.test(wanted) ? wanted : null
  // Another side or another day is another list: back to its first page.
  const change = (name: string, value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value === '') {
        next.delete(name)
      } else {
        next.set(name, value)
      }
      next.delete('page')
      return next
    })
  const items = useQuery(
    openItemsOptions(role, {
      side,
      asOf,
      limit: paging.size,
      offset: paging.offset,
    }),
  )
  return (
    <QueryPanel
      title="Open items"
      query={items}
      loading="Reading the open items…"
    >
      {(data) => {
        const shown = side === 'payable' ? data.payables : data.receivables
        if (data.receivables.count + data.payables.count === 0) {
          return (
            <NoDataFound
              primaryText="Nothing is open."
              secondaryText="Open items appear once invoices are booked."
            />
          )
        }
        return (
          <Stack gap="lg">
            <Text c="dimmed">
              An open item is what is left of an invoice in the books, so the
              totals are the balances of accounts 1200 and 3300.
            </Text>
            <Ageing data={data} />
            <Group align="flex-end" gap="md">
              <SegmentedControl
                aria-label="Which side"
                data={SIDES}
                value={side}
                onChange={(value) => change('side', value)}
              />
              <TextInput
                type="date"
                label="Ages counted to"
                value={data.asOf}
                onChange={(event) => change('asOf', event.currentTarget.value)}
              />
            </Group>
            {shown.count === 0 ? (
              <NoDataFound primaryText="Nothing is open on this side." />
            ) : (
              <>
                <DataTable
                  caption={`${count(shown.count)} open items of ${count(shown.partners)} partners`}
                  columns={['Partner', 'Invoice', 'Due', 'Age', 'Days', 'Open (EUR)']}
                  textColumns={4}
                  rows={shown.items.map((item, index) => ({
                    key: `${paging.offset + index}`,
                    cells: [
                      `${item.partnerNo} ${item.partnerName}`,
                      item.invoiceNo === null ? (
                        'Without an invoice'
                      ) : (
                        <ViewLink
                          to={`/invoices/${encodeURIComponent(item.invoiceNo)}`}
                        >
                          {item.invoiceNo}
                        </ViewLink>
                      ),
                      item.dueDate ?? '',
                      bucketLabel(item.bucket),
                      item.daysOverdue === null || item.daysOverdue <= 0
                        ? ''
                        : count(item.daysOverdue),
                      amount(item.openCents),
                    ],
                  }))}
                />
                <TablePagination total={shown.count} paging={paging} />
              </>
            )}
          </Stack>
        )
      }}
    </QueryPanel>
  )
}
