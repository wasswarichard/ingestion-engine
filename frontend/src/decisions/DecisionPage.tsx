/**
 * One question: its evidence, what the system proposes, the answers given
 * so far, and the form to answer it. An answer is first previewed (the
 * server applies it and rolls it back) and only then given.
 */
import {
  Alert,
  Button,
  Group,
  List,
  Modal,
  Stack,
  Text,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { IconAlertTriangle, IconCheck, IconEye } from '@tabler/icons-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  failureDetails,
  failureMessage,
  type Role,
} from '../api/client.ts'
import { DataTable } from '../components/ui/DataTable.tsx'
import { QueryPanel } from '../components/ui/QueryPanel.tsx'
import { StatusBadge } from '../components/ui/StatusBadge.tsx'
import { ViewLink } from '../components/ui/ViewLink.tsx'
import { amount, decisionLabel } from '../labels.ts'
import {
  decisionOptions,
  giveAnswer,
  previewAnswer,
} from '../queries/decisions.options.ts'
import type { Choice, DecisionDetail, Effect } from '../schemas/decisions.ts'
import { AnswerInput } from './AnswerInput.tsx'
import { describeChoice, effectSummary, evidence, moment } from './words.ts'

/** The sentence for a failed preview or answer, with the fields at fault. */
function Failure({ error }: { error: unknown }) {
  const details = failureDetails(error)
  return (
    <Alert
      color="red"
      title="This did not work"
      icon={<IconAlertTriangle aria-hidden="true" />}
    >
      {failureMessage(error)}
      {details.map((detail) => (
        <Text key={detail.path} size="sm">
          {detail.message}
        </Text>
      ))}
    </Alert>
  )
}

function EffectView({ effect }: { effect: Effect }) {
  return (
    <Stack gap="md">
      <List>
        {effectSummary(effect).map((line) => (
          <List.Item key={line}>{line}</List.Item>
        ))}
      </List>
      {effect.accounts.length > 0 && (
        <DataTable
          caption="Accounts whose balance changes, in EUR"
          columns={['Account', 'Name', 'Before', 'After', 'Change']}
          textColumns={2}
          rows={effect.accounts.map((account) => ({
            key: account.account,
            cells: [
              account.account,
              account.name,
              amount(account.before),
              amount(account.after),
              amount(account.after - account.before),
            ],
          }))}
        />
      )}
    </Stack>
  )
}

function Question({ decision, role }: { decision: DecisionDetail; role: Role }) {
  const queryClient = useQueryClient()
  const [choice, setChoice] = useState<Choice | null>(
    decision.choice ?? decision.proposal,
  )
  const preview = useMutation({
    mutationFn: (wanted: Choice) => previewAnswer(role, decision.id, wanted),
  })
  const answer = useMutation({
    mutationFn: (wanted: Choice) => giveAnswer(role, decision.id, wanted),
    onSuccess: async (effect) => {
      preview.reset()
      notifications.show({
        color: 'green',
        icon: <IconCheck aria-hidden="true" />,
        title: 'Answer recorded',
        message: effectSummary(effect).join(' '),
      })
      // An answer changes the books, the open items and what waits.
      await queryClient.invalidateQueries()
    },
  })
  const answered = decision.status === 'decided'
  const same =
    answered && JSON.stringify(choice) === JSON.stringify(decision.choice)
  const close = () => {
    preview.reset()
    answer.reset()
  }
  return (
    <Stack gap="lg">
      <Group gap="sm">
        <StatusBadge status={answered ? 'done' : 'pending'} />
        <Text c="dimmed">
          {decision.choice === null
            ? 'Open'
            : `Answered: ${describeChoice(decision.kind, decision.choice)}`}
        </Text>
      </Group>
      <DataTable
        caption="What it is about"
        columns={['', 'Value']}
        textColumns={2}
        minWidth="14rem"
        rows={evidence(decision.kind, decision.subject).map(([label, value]) => ({
          key: label,
          cells: [label, value],
        }))}
      />
      <Text>
        <strong>Proposed by the system:</strong>{' '}
        {decision.proposal === null
          ? 'nothing. Nothing in the data makes one answer more likely than another.'
          : describeChoice(decision.kind, decision.proposal)}
      </Text>
      {decision.answers.length > 0 && (
        <DataTable
          caption="Answers so far; the last one is in force"
          columns={['No.', 'Answer', 'By', 'When']}
          textColumns={4}
          rows={decision.answers.map((given) => ({
            key: String(given.answerNo),
            cells: [
              String(given.answerNo),
              describeChoice(decision.kind, given.choice),
              given.decidedBy,
              moment(given.decidedAt),
            ],
          }))}
        />
      )}
      <Stack gap="sm">
        <Title order={3}>{answered ? 'Change the answer' : 'Your answer'}</Title>
        {answered && (
          <Text c="dimmed">
            What the present answer booked is reversed and booked again under
            the new one. Both answers stay on record.
          </Text>
        )}
        <AnswerInput decision={decision} value={choice} onChange={setChoice} />
        {preview.isError && <Failure error={preview.error} />}
        <Group gap="sm">
          <Button
            leftSection={<IconEye aria-hidden="true" size="1rem" />}
            disabled={choice === null || same}
            loading={preview.isPending}
            onClick={() => preview.mutate(choice as Choice)}
          >
            See what it would do
          </Button>
          {same && (
            <Text size="sm" c="dimmed">
              This is the present answer.
            </Text>
          )}
        </Group>
      </Stack>
      <Modal
        opened={preview.isSuccess}
        onClose={close}
        title="What this answer does"
        size="lg"
      >
        {preview.isSuccess && (
          <Stack gap="md">
            <Text>
              <strong>{describeChoice(decision.kind, choice as Choice)}</strong>
            </Text>
            <EffectView effect={preview.data} />
            <Text size="sm" c="dimmed">
              Nothing has been changed yet. The answer can be changed later.
            </Text>
            {answer.isError && <Failure error={answer.error} />}
            <Group justify="flex-end" gap="sm">
              <Button variant="default" onClick={close}>
                Cancel
              </Button>
              <Button
                loading={answer.isPending}
                onClick={() => answer.mutate(choice as Choice)}
              >
                Give this answer
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  )
}

/** The question named in the address, for the finance lead. */
export function DecisionPage({ role }: { role: Role }) {
  const { id = '' } = useParams()
  const decision = useQuery(decisionOptions(role, id))
  return (
    <Stack gap="lg">
      <ViewLink to="/decisions">Back to the questions</ViewLink>
      <QueryPanel
        title={
          decision.data === undefined ? 'Question' : decisionLabel(decision.data.kind)
        }
        query={decision}
        loading="Reading the question…"
      >
        {(data) => (
          // A new answer is a new question to show: start its form afresh.
          <Question key={data.answers.length} decision={data} role={role} />
        )}
      </QueryPanel>
    </Stack>
  )
}
