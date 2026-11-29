/**
 * One invoice from the export to the books and to the bank: each version
 * with the file and line it was read from, each booking with its lines,
 * the payments matched to it, and why it waits when it does.
 */
import { Alert, Badge, Group, Stack, Text, Title } from '@mantine/core'
import { IconClock } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import type { Role } from '../api/client.ts'
import { DataTable } from '../components/ui/DataTable.tsx'
import { NoDataFound } from '../components/ui/NoDataFound.tsx'
import { QueryPanel } from '../components/ui/QueryPanel.tsx'
import { ViewLink } from '../components/ui/ViewLink.tsx'
import { amount, reasonLabel } from '../labels.ts'
import { invoiceTraceOptions } from '../queries/lineage.options.ts'
import type { InvoiceTrace } from '../schemas/lineage.ts'

type Version = InvoiceTrace['versions'][number]

function VersionCard({ version, current }: { version: Version; current: boolean }) {
  const name = `Version ${version.versionNo}`
  return (
    <Stack component="article" aria-label={name} gap="xs">
      <Group gap="sm">
        <Title order={3}>{name}</Title>
        <Badge color={current ? 'blue' : 'gray'}>
          {current ? 'Current' : 'Replaced'}
        </Badge>
      </Group>
      <Text>
        {amount(version.grossCents)} {version.currency} gross, marked "
        {version.sourceStatus}" in the export. Read from{' '}
        <strong>
          {version.source.file}:{version.source.line}
        </strong>
        .
      </Text>
      {version.entries.length === 0 ? (
        <Text c="dimmed">Not booked.</Text>
      ) : (
        version.entries.map((entry, index) => (
          <DataTable
            key={`${entry.rule} ${index}`}
            caption={`Booked on ${entry.entryDate} by rule ${entry.rule}${entry.stands ? '' : ' (no longer stands)'}`}
            columns={['Account', 'Debit', 'Credit']}
            rows={entry.lines.map((line, lineIndex) => ({
              key: `${lineIndex}`,
              cells: [
                <ViewLink key="account" to={`/books/accounts/${line.account}`}>
                  {line.account}
                </ViewLink>,
                line.side === 'debit' ? amount(line.cents) : '',
                line.side === 'credit' ? amount(line.cents) : '',
              ],
            }))}
          />
        ))
      )}
    </Stack>
  )
}

/** The path of the invoice named in the address, for both roles. */
export function InvoicePage({ role }: { role: Role }) {
  const { invoiceNo = '' } = useParams()
  const trace = useQuery(invoiceTraceOptions(role, invoiceNo))
  return (
    <Stack gap="lg">
      <ViewLink to="/books">Back to the books</ViewLink>
      <QueryPanel
        title={`Invoice ${invoiceNo}`}
        query={trace}
        loading="Following the invoice…"
      >
        {(data) => (
          <Stack gap="lg">
            <Text c="dimmed">Partner {data.partnerNo}</Text>
            {data.waitingFor.length > 0 && (
              <Alert
                color="yellow"
                title="The current version is not booked yet"
                icon={<IconClock aria-hidden="true" />}
              >
                {data.waitingFor.map(reasonLabel).join('; ')}
              </Alert>
            )}
            {data.versions.map((version, index) => (
              <VersionCard
                key={version.versionNo}
                version={version}
                current={index === data.versions.length - 1}
              />
            ))}
            {data.payments.length === 0 ? (
              <NoDataFound primaryText="No payment is matched to this invoice." />
            ) : (
              <DataTable
                caption="Payments matched to it, in the invoice's currency"
                columns={['Date', 'Bank transaction', 'Rule', 'Source', 'Amount']}
                textColumns={4}
                rows={data.payments.map((payment) => ({
                  key: payment.txId,
                  cells: [
                    payment.bookingDate,
                    payment.txId,
                    payment.rule,
                    `${payment.source.file}:${payment.source.line}`,
                    amount(payment.cents),
                  ],
                }))}
              />
            )}
          </Stack>
        )}
      </QueryPanel>
    </Stack>
  )
}
