/**
 * The loads: every batch of the export, how far its load has come, and the
 * button that starts one. While a load is queued or running the panel asks
 * again every second and a half, so the stages fill in as they finish.
 */
import {
  Alert,
  Button,
  Divider,
  Group,
  Stack,
  Text,
  Title,
} from '@mantine/core'
import { IconAlertTriangle, IconPlayerPlay } from '@tabler/icons-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useEffect } from 'react'
import { failureMessage, type Role } from '../api/client.ts'
import { NoDataFound } from '../components/ui/NoDataFound.tsx'
import { QueryPanel } from '../components/ui/QueryPanel.tsx'
import { StatusBadge } from '../components/ui/StatusBadge.tsx'
import { batchLabel, stageCounts, stageLabel } from '../labels.ts'
import {
  inProgress,
  loadsOptions,
  startLoad,
} from '../queries/loads.options.ts'
import { queryKeys } from '../queries/queryKeys.ts'
import type { Load } from '../schemas/loads.ts'

/**
 * Whether the batch can be started now, and if not, why. A later export
 * corrects an earlier one, so it waits until the earlier ones are done.
 */
function blockedBy(earlier: Load[]): string | null {
  const waitingFor = earlier.find((other) => other.status !== 'done')
  return waitingFor === undefined
    ? null
    : `Load ${batchLabel(waitingFor.batch).toLowerCase()} first.`
}

interface LoadCardProps {
  load: Load
  earlier: Load[]
  onStart: (batch: string) => void
  starting: boolean
}

function LoadCard({ load, earlier, onStart, starting }: LoadCardProps) {
  const shown = load.queued && load.status !== 'running' ? 'queued' : load.status
  const blocked = blockedBy(earlier)
  const canStart = load.status !== 'done' && !inProgress(load)
  const name = batchLabel(load.batch)
  return (
    <Stack component="article" aria-label={name} gap="sm">
      <Group gap="sm">
        <Title order={3}>{name}</Title>
        <StatusBadge status={shown} />
      </Group>
      {load.status === 'failed' && !load.queued && (
        <Alert
          color="red"
          title="This load failed"
          icon={<IconAlertTriangle aria-hidden="true" />}
        >
          {load.error}
        </Alert>
      )}
      {load.stages.length > 0 && (
        // A list, not a table: on a narrow screen each stage wraps onto
        // its own lines and nothing has to be scrolled to.
        <Stack
          component="ol"
          className="plain-list"
          aria-label={`Stages of ${name.toLowerCase()}`}
          gap="sm"
        >
          {load.stages.map((stage) => (
            <Stack key={stage.stage} component="li" gap={0}>
              <Group gap="sm">
                <Text fw={600} className="stage-name">
                  {stageLabel(stage.stage)}
                </Text>
                <StatusBadge status={stage.status} />
              </Group>
              <Text size="sm" c="dimmed">
                {stageCounts(stage.stage, stage.counts)}
              </Text>
            </Stack>
          ))}
        </Stack>
      )}
      {canStart && (
        <Group gap="sm">
          <Button
            disabled={blocked !== null}
            loading={starting}
            leftSection={<IconPlayerPlay aria-hidden="true" size="1rem" />}
            onClick={() => onStart(load.batch)}
          >
            {load.status === 'failed' ? 'Try again' : 'Start the load'}
          </Button>
          {blocked !== null && (
            <Text size="sm" c="dimmed">
              {blocked}
            </Text>
          )}
        </Group>
      )}
    </Stack>
  )
}

/** The panel of loads, for the finance lead. */
export function LoadsPanel({ role }: { role: Role }) {
  const queryClient = useQueryClient()
  const loads = useQuery(loadsOptions(role))
  const start = useMutation({
    mutationFn: (batch: string) => startLoad(role, batch),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.loads.all }),
  })
  // What was loaded and what waits change when a load moves on, so every
  // other panel is asked again whenever the state of the loads changes.
  const state = (loads.data ?? [])
    .map((load) => `${load.batch} ${load.status} ${load.stages.length}`)
    .join()
  useEffect(() => {
    void queryClient.invalidateQueries({
      predicate: (query) => query.queryKey[0] !== queryKeys.loads.all[0],
    })
  }, [queryClient, state])

  return (
    <QueryPanel title="Loads" query={loads} loading="Reading the loads…">
      {(data) => (
        <Stack gap="md">
          {start.isError && (
            <Alert
              color="red"
              title="The load could not be started"
              icon={<IconAlertTriangle aria-hidden="true" />}
            >
              {failureMessage(start.error)}
            </Alert>
          )}
          {data.length === 0 ? (
            <NoDataFound primaryText="The export folder holds no files to load." />
          ) : (
            <Stack gap="lg">
              {data.map((load, index) => (
                <Fragment key={load.batch}>
                  {index > 0 && <Divider />}
                  <LoadCard
                    load={load}
                    earlier={data.slice(0, index)}
                    onStart={start.mutate}
                    starting={start.isPending}
                  />
                </Fragment>
              ))}
            </Stack>
          )}
        </Stack>
      )}
    </QueryPanel>
  )
}
