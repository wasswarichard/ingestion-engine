/**
 * What the overview says about the result: what was loaded, what was
 * found, what is booked and what waits. One call to the API feeds all of
 * it; it is asked again whenever a load moves on.
 */
import { Paper, SimpleGrid, Stack, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import type { Role } from '../api/client.ts'
import { DataTable } from '../components/ui/DataTable.tsx'
import { NoDataFound } from '../components/ui/NoDataFound.tsx'
import { QueryPanel } from '../components/ui/QueryPanel.tsx'
import { ViewLink } from '../components/ui/ViewLink.tsx'
import {
  batchLabel,
  count,
  decisionLabel,
  findingLabel,
  reasonLabel,
} from '../labels.ts'
import { qualityOptions } from '../queries/quality.options.ts'
import type { Quality, Tally } from '../schemas/quality.ts'

function Waiting({ caption, items }: { caption: string; items: Tally[] }) {
  if (items.length === 0) {
    return null
  }
  return (
    <DataTable
      caption={caption}
      columns={['Reason', 'Count']}
      rows={items.map((item) => ({
        key: item.name,
        cells: [reasonLabel(item.name), count(item.count)],
      }))}
    />
  )
}

interface FigureProps {
  title: string
  value: string
  /** A view that shows what the figure counts. */
  to?: string
}

function Figure({ title, value, to }: FigureProps) {
  return (
    <Paper p="md">
      <Text size="sm" c="dimmed">
        {title}
      </Text>
      <Text size="xl" fw={700}>
        {value}
      </Text>
      {to !== undefined && <ViewLink to={to}>Answer them</ViewLink>}
    </Paper>
  )
}

function Result({ data }: { data: Quality }) {
  if (data.files.length === 0) {
    return (
      <NoDataFound
        primaryText="Nothing has been loaded yet."
        secondaryText="Start the first load above."
      />
    )
  }
  const { invoices, bank } = data
  const open = data.decisions.reduce((sum, item) => sum + item.open, 0)
  return (
    <Stack gap="lg">
      <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }}>
        <Figure
          title="Invoices booked"
          value={`${count(invoices.booked)} of ${count(invoices.invoices)}`}
        />
        <Figure
          title="Bank transactions booked"
          value={`${count(bank.booked)} of ${count(bank.transactions)}`}
        />
        <Figure
          title="Questions for you"
          value={count(open)}
          to={open > 0 ? '/decisions' : undefined}
        />
        <Figure
          title="Bookings traced to a file and line"
          value={`${count(data.lineage.traced)} of ${count(data.lineage.lines)}`}
        />
      </SimpleGrid>

      <DataTable
        caption="What was loaded"
        columns={['Export', 'File', 'Rows', 'Loaded', 'Repeats', 'Rejected']}
        textColumns={2}
        rows={data.files.map((file) => ({
          key: `${file.batch} ${file.name}`,
          cells: [
            batchLabel(file.batch),
            file.name,
            count(file.rows),
            count(file.loaded),
            count(file.duplicates),
            count(file.rejected),
          ],
        }))}
      />

      <Waiting caption="Invoices that wait" items={invoices.waiting} />
      <Waiting caption="Bank transactions that wait" items={bank.waiting} />

      {data.decisions.length > 0 && (
        <DataTable
          caption="Questions only you can answer"
          columns={['Question', 'Open', 'Answered']}
          rows={data.decisions.map((item) => ({
            key: item.kind,
            cells: [decisionLabel(item.kind), count(item.open), count(item.decided)],
          }))}
        />
      )}

      {data.findings.length > 0 && (
        <DataTable
          caption="What the system noticed about rows (a warning does not stop a row from loading)"
          columns={['Finding', 'Severity', 'Rows']}
          textColumns={2}
          rows={data.findings.map((item) => ({
            key: `${item.severity} ${item.code}`,
            cells: [findingLabel(item.code), item.severity, count(item.count)],
          }))}
        />
      )}
    </Stack>
  )
}

/** The panel that says how good the result is, for the finance lead. */
export function QualityPanel({ role }: { role: Role }) {
  const quality = useQuery(qualityOptions(role))
  return (
    <QueryPanel
      title="How good is the result?"
      query={quality}
      loading="Counting what was loaded…"
    >
      {(data) => <Result data={data} />}
    </QueryPanel>
  )
}
