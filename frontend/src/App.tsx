/**
 * The root component of the interface: the page's header, the choice of
 * who is looking, the views, and the view the address names. Sits inside
 * the theme, the router and the query client that `main.tsx` provides.
 */
import {
  Button,
  Container,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  Title,
  useMantineTheme,
} from '@mantine/core'
import { Link, Route, Routes, useLocation } from 'react-router-dom'
import type { Role } from './api/client.ts'
import { AccountPage } from './books/AccountPage.tsx'
import { BooksPage } from './books/BooksPage.tsx'
import { NoDataFound } from './components/ui/NoDataFound.tsx'
import { DecisionPage } from './decisions/DecisionPage.tsx'
import { DecisionsPage } from './decisions/DecisionsPage.tsx'
import { InvoicePage } from './invoices/InvoicePage.tsx'
import { OpenItemsPage } from './openitems/OpenItemsPage.tsx'
import { Overview } from './overview/Overview.tsx'
import { ROLE_NAMES, useRole, useViewLink } from './role.ts'

const ROLES = Object.entries(ROLE_NAMES).map(([value, label]) => ({
  value,
  label,
}))

/** The views, with the paths that belong to each. */
const VIEWS = [
  { path: '/', label: 'Overview', under: [] as string[] },
  { path: '/books', label: 'Books', under: ['/books', '/invoices'] },
  { path: '/open-items', label: 'Open items', under: ['/open-items'] },
  { path: '/decisions', label: 'Questions', under: ['/decisions'] },
]

function Views() {
  const link = useViewLink()
  const { pathname } = useLocation()
  return (
    <Group component="nav" aria-label="Views" gap="xs" mb="lg">
      {VIEWS.map((view) => {
        const current =
          pathname === view.path ||
          view.under.some((start) => pathname.startsWith(start))
        return (
          <Button
            key={view.path}
            component={Link}
            to={link(view.path)}
            variant={current ? 'light' : 'subtle'}
            aria-current={current ? 'page' : undefined}
          >
            {view.label}
          </Button>
        )
      })}
    </Group>
  )
}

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
      <Views />
      <Stack component="main" gap="lg">
        <Routes>
          <Route path="/" element={<Overview role={role} />} />
          <Route path="/books" element={<BooksPage role={role} />} />
          <Route
            path="/books/accounts/:number"
            element={<AccountPage role={role} />}
          />
          <Route path="/open-items" element={<OpenItemsPage role={role} />} />
          <Route
            path="/invoices/:invoiceNo"
            element={<InvoicePage role={role} />}
          />
          <Route path="/decisions" element={<DecisionsPage role={role} />} />
          <Route
            path="/decisions/:id"
            element={<DecisionPage role={role} />}
          />
          <Route
            path="*"
            element={
              <Paper>
                <NoDataFound
                  primaryText="There is no such page."
                  secondaryText="Choose a view above."
                />
              </Paper>
            }
          />
        </Routes>
      </Stack>
    </Container>
  )
}

export default App
