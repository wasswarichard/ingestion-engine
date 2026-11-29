/**
 * The overview: the first screen. For the finance lead it shows the loads
 * and how good the result is. The tax advisor may not see either (the
 * server decides that); they are told so and what they can read instead.
 */
import { Paper, Text, Title } from '@mantine/core'
import type { Role } from '../api/client.ts'
import { ViewLink } from '../components/ui/ViewLink.tsx'
import { LoadsPanel } from './LoadsPanel.tsx'
import { QualityPanel } from './QualityPanels.tsx'

/** The first screen, according to who is looking. */
export function Overview({ role }: { role: Role }) {
  if (role === 'tax_advisor') {
    return (
      <Paper component="section" aria-labelledby="advisor-overview">
        <Title order={2} id="advisor-overview" mb="md">
          Overview
        </Title>
        <Text>
          Loading the export and answering its questions is the finance lead's
          part. As tax advisor you read the <ViewLink to="/books">books</ViewLink>
          , the <ViewLink to="/open-items">open items</ViewLink>, and the path
          of any number back to the file and line it came from.
        </Text>
      </Paper>
    )
  }
  return (
    <>
      <LoadsPanel role={role} />
      <QualityPanel role={role} />
    </>
  )
}
