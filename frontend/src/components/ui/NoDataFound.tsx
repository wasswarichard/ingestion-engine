/**
 * The state of a data view that loaded and has nothing to show. It says
 * what is missing and, where there is one, what to do about it.
 */
import { Stack, Text, ThemeIcon } from '@mantine/core'
import { IconInfoCircle } from '@tabler/icons-react'

interface NoDataFoundProps {
  /** What is not there, in one short sentence. */
  primaryText: string
  /** What the reader can do about it. */
  secondaryText?: string
}

/** Says that there is nothing to show. */
export function NoDataFound({ primaryText, secondaryText }: NoDataFoundProps) {
  return (
    <Stack align="center" gap="xs" py="md">
      <ThemeIcon color="gray" variant="light" size="lg" radius="xl">
        <IconInfoCircle aria-hidden="true" />
      </ThemeIcon>
      <Text fw={600}>{primaryText}</Text>
      {secondaryText !== undefined && (
        <Text size="sm" c="dimmed" ta="center">
          {secondaryText}
        </Text>
      )}
    </Stack>
  )
}
