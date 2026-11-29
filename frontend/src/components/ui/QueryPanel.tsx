/**
 * A titled panel around something fetched from the API. It renders the
 * three states every data panel has, so no screen forgets one: loading,
 * an error with Retry, and the data (which may itself be empty).
 */
import { Group, Loader, Paper, Text, Title } from '@mantine/core'
import type { UseQueryResult } from '@tanstack/react-query'
import { useId, type ReactNode } from 'react'
import { ErrorState } from './ErrorState.tsx'

interface QueryPanelProps<T> {
  title: string
  query: UseQueryResult<T>
  /** Said while nothing has arrived yet. */
  loading: string
  /** Renders the data once it is there. */
  children: (data: T) => ReactNode
}

/** A panel that shows a query's loading, error and data states. */
export function QueryPanel<T>({
  title,
  query,
  loading,
  children,
}: QueryPanelProps<T>) {
  const heading = useId()
  return (
    <Paper component="section" aria-labelledby={heading}>
      <Title order={2} id={heading} mb="md">
        {title}
      </Title>
      {query.isPending && (
        <Group role="status" gap="sm">
          <Loader size="sm" aria-hidden="true" />
          <Text c="dimmed">{loading}</Text>
        </Group>
      )}
      {query.isError && (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      )}
      {query.isSuccess && children(query.data)}
    </Paper>
  )
}
