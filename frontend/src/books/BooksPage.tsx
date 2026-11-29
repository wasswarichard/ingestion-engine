/**
 * The books: what stands on every account. Each account leads on to its
 * lines, and each line to the invoice or payment and its place in the
 * export.
 */
import { Button, Group, Stack, Text, TextInput } from '@mantine/core'
import { IconSearch } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Role } from '../api/client.ts'
import { DataTable } from '../components/ui/DataTable.tsx'
import { NoDataFound } from '../components/ui/NoDataFound.tsx'
import { QueryPanel } from '../components/ui/QueryPanel.tsx'
import { ViewLink } from '../components/ui/ViewLink.tsx'
import { amount } from '../labels.ts'
import { trialBalanceOptions } from '../queries/books.options.ts'
import { useViewLink } from '../role.ts'

/** A box to go straight to one invoice by its number. */
function FindInvoice() {
  const [invoiceNo, setInvoiceNo] = useState('')
  const navigate = useNavigate()
  const link = useViewLink()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void navigate(link(`/invoices/${encodeURIComponent(invoiceNo.trim())}`))
  }
  return (
    <form onSubmit={submit}>
      <Group align="flex-end" gap="sm">
        <TextInput
          label="Follow one invoice"
          description="From the file it came from to its bookings and payments"
          placeholder="Invoice number"
          value={invoiceNo}
          onChange={(event) => setInvoiceNo(event.currentTarget.value)}
        />
        <Button
          type="submit"
          variant="light"
          disabled={invoiceNo.trim() === ''}
          leftSection={<IconSearch aria-hidden="true" size="1rem" />}
        >
          Show
        </Button>
      </Group>
    </form>
  )
}

/** The trial balance, for both roles. */
export function BooksPage({ role }: { role: Role }) {
  const balance = useQuery(trialBalanceOptions(role))
  return (
    <QueryPanel title="Books" query={balance} loading="Reading the books…">
      {(data) =>
        data.accounts.length === 0 ? (
          <NoDataFound
            primaryText="There are no books yet."
            secondaryText="They appear once the first export is loaded."
          />
        ) : (
          <Stack gap="lg">
            <Text c="dimmed">
              Every account of the chart, in EUR. A negative balance is a
              credit balance. Choose an account to see where its figure comes
              from.
            </Text>
            <DataTable
              caption="Trial balance"
              columns={['Account', 'Name', 'Debit', 'Credit', 'Balance']}
              textColumns={2}
              rows={data.accounts.map((account) => ({
                key: account.number,
                cells: [
                  <ViewLink key="account" to={`/books/accounts/${account.number}`}>
                    {account.number}
                  </ViewLink>,
                  account.name,
                  amount(account.debitCents),
                  amount(account.creditCents),
                  amount(account.balanceCents),
                ],
              }))}
              footer={[
                'Total',
                '',
                amount(data.debitCents),
                amount(data.creditCents),
                amount(data.debitCents - data.creditCents),
              ]}
            />
            <FindInvoice />
          </Stack>
        )
      }
    </QueryPanel>
  )
}
