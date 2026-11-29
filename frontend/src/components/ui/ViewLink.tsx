/**
 * A link to another view of the interface. It keeps who is looking, so
 * following a number never changes the role.
 */
import { Anchor } from '@mantine/core'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useViewLink } from '../../role.ts'

/** Links to a path of the interface, carrying the role over. */
export function ViewLink({ to, children }: { to: string; children: ReactNode }) {
  const link = useViewLink()
  return (
    <Anchor component={Link} to={link(to)}>
      {children}
    </Anchor>
  )
}
