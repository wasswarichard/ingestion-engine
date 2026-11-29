/**
 * The status of a load or a stage as a badge. The word and the icon carry
 * the meaning; the colour only supports them.
 */
import { Badge } from '@mantine/core'
import {
  IconCheck,
  IconClock,
  IconLoader2,
  IconMinus,
  IconX,
  type Icon,
} from '@tabler/icons-react'
import { statusLabel } from '../../labels.ts'

const LOOKS: Record<string, { color: string; icon: Icon }> = {
  done: { color: 'green', icon: IconCheck },
  failed: { color: 'red', icon: IconX },
  running: { color: 'blue', icon: IconLoader2 },
  queued: { color: 'blue', icon: IconClock },
}

const PLAIN = { color: 'gray', icon: IconMinus }

/** Shows a status as an icon and a word. */
export function StatusBadge({ status }: { status: string }) {
  const { color, icon: StatusIcon } = Object.hasOwn(LOOKS, status)
    ? LOOKS[status]
    : PLAIN
  return (
    <Badge
      color={color}
      // Never shortened: the word is what says the status.
      miw="max-content"
      leftSection={<StatusIcon aria-hidden="true" size="0.85rem" />}
    >
      {statusLabel(status)}
    </Badge>
  )
}
