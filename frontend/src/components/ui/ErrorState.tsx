/**
 * The state of a data view whose loading failed. Distinct from
 * `NoDataFound`: a failed fetch must never be mistaken for "there is
 * nothing", and it offers to try again.
 */
import { Button, Stack, Text, ThemeIcon } from '@mantine/core'
import { IconAlertTriangle, IconRefresh } from '@tabler/icons-react'
import { failureMessage } from '../../api/client.ts'

interface ErrorStateProps {
  /**
   * The failure itself, always the query's `error` and never a sentence
   * written at the call site, so every failed view words it the same way.
   */
  error: unknown
  /** When given, a Retry button calls it. */
  onRetry?: () => void
}

/** Says that loading failed, why, and offers Retry. */
export function ErrorState({ error, onRetry }: ErrorStateProps) {
  return (
    <Stack role="alert" align="center" gap="xs" py="md">
      <ThemeIcon color="red" variant="light" size="lg" radius="xl">
        <IconAlertTriangle aria-hidden="true" />
      </ThemeIcon>
      <Text fw={600}>This could not be loaded</Text>
      <Text size="sm" c="dimmed" ta="center">
        {failureMessage(error)}
      </Text>
      {onRetry && (
        <Button
          variant="light"
          leftSection={<IconRefresh aria-hidden="true" size="1rem" />}
          onClick={onRetry}
        >
          Retry
        </Button>
      )}
    </Stack>
  )
}
