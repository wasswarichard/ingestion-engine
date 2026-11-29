/**
 * The queue of questions only the finance lead can answer: what each is
 * about, what the system proposes, and the answer once given. A page at a
 * time; each question leads to its own screen.
 */
import { Paper, SegmentedControl, Stack, Text, Title } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import type { Role } from '../api/client.ts'
import { DataTable } from '../components/ui/DataTable.tsx'
import { NoDataFound } from '../components/ui/NoDataFound.tsx'
import { QueryPanel } from '../components/ui/QueryPanel.tsx'
import { StatusBadge } from '../components/ui/StatusBadge.tsx'
import { TablePagination } from '../components/ui/TablePagination.tsx'
import { ViewLink } from '../components/ui/ViewLink.tsx'
import { count, decisionLabel } from '../labels.ts'
import { usePaging } from '../paging.ts'
import { decisionsOptions } from '../queries/decisions.options.ts'
import { describeChoice, evidence } from './words.ts'

const FILTERS = [
  { value: 'open', label: 'Open' },
  { value: 'decided', label: 'Answered' },
  { value: 'all', label: 'All' },
]

function Queue({ role }: { role: Role }) {
  const [params, setParams] = useSearchParams()
  const paging = usePaging()
  const wanted = params.get('status')
  const filter = wanted === 'decided' || wanted === 'all' ? wanted : 'open'
  const decisions = useQuery(
    decisionsOptions(role, {
      status: filter === 'all' ? null : filter,
      limit: paging.size,
      offset: paging.offset,
    }),
  )
  // Another filter is another list: back to its first page.
  const choose = (value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.set('status', value)
      next.delete('page')
      return next
    })
  return (
    <QueryPanel
      title="Questions for you"
      query={decisions}
      loading="Reading the questions…"
    >
      {(data) => (
        <Stack gap="lg">
          <Text c="dimmed">
            {data.open === 0
              ? 'Every question is answered.'
              : `${count(data.open)} ${data.open === 1 ? 'question is' : 'questions are'} open. Nothing that waits for one is booked with a guess.`}
          </Text>
          <SegmentedControl
            aria-label="Which questions"
            data={FILTERS}
            value={filter}
            onChange={choose}
          />
          {data.total === 0 ? (
            <NoDataFound
              primaryText={
                filter === 'decided'
                  ? 'No question is answered yet.'
                  : 'There is no question here.'
              }
            />
          ) : (
            <>
              <DataTable
                caption={`${count(data.total)} ${data.total === 1 ? 'question' : 'questions'}`}
                columns={['Question', 'About', 'Proposed', 'Answer', 'Status']}
                textColumns={5}
                rows={data.items.map((decision) => ({
                  key: decision.id,
                  cells: [
                    <ViewLink key="question" to={`/decisions/${decision.id}`}>
                      {decisionLabel(decision.kind)}
                    </ViewLink>,
                    evidence(decision.kind, decision.subject)
                      .slice(0, 2)
                      .map(([label, value]) => `${label}: ${value}`)
                      .join('; '),
                    decision.proposal === null
                      ? 'No proposal'
                      : describeChoice(decision.kind, decision.proposal),
                    decision.choice === null
                      ? ''
                      : describeChoice(decision.kind, decision.choice),
                    <StatusBadge
                      key="status"
                      status={decision.status === 'open' ? 'pending' : 'done'}
                    />,
                  ],
                }))}
              />
              <TablePagination total={data.total} paging={paging} />
            </>
          )}
        </Stack>
      )}
    </QueryPanel>
  )
}

/** The queue for the finance lead; a note for the tax advisor. */
export function DecisionsPage({ role }: { role: Role }) {
  if (role === 'tax_advisor') {
    return (
      <Paper component="section" aria-labelledby="advisor-decisions">
        <Title order={2} id="advisor-decisions" mb="md">
          Questions
        </Title>
        <Text>
          Answering the questions of the migration is the finance lead's
          part. What their answers booked is in the books.
        </Text>
      </Paper>
    )
  }
  return <Queue role={role} />
}
