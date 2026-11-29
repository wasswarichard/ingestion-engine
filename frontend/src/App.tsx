/**
 * The root component of the interface: the page's header, the choice of
 * who is looking, and the screen below it. Sits inside the theme and the
 * query client that `main.tsx` provides.
 */
import {
  Container,
  Group,
  SegmentedControl,
  Stack,
  Text,
  Title,
  useMantineTheme,
} from '@mantine/core'
import type { Role } from './api/client.ts'
import { Overview } from './overview/Overview.tsx'
import { ROLE_NAMES, useRole } from './role.ts'

const ROLES = Object.entries(ROLE_NAMES).map(([value, label]) => ({
  value,
  label,
}))

/** The page of the application. */
function App() {
  const [role, setRole] = useRole()
  const theme = useMantineTheme()
  return (
    <Container size={theme.other.pageSize as string} py="xl">
      <Group component="header" justify="space-between" align="flex-end" mb="lg">
        <div>
          <Title order={1}>Ingestion engine</Title>
          <Text c="dimmed">Migration of the books</Text>
        </div>
        <Group gap="xs">
          <Text size="sm" id="looking-as">
            Looking as
          </Text>
          <SegmentedControl
            aria-labelledby="looking-as"
            data={ROLES}
            value={role}
            onChange={(value) => setRole(value as Role)}
          />
        </Group>
      </Group>
      <Stack component="main" gap="lg">
        <Overview role={role} />
      </Stack>
    </Container>
  )
}

export default App
