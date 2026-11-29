/**
 * The pager under a list that can grow: which rows are shown out of how
 * many, how long a page is, and the page numbers. One component for every
 * such list.
 */
import { Group, Pagination, Select, Text } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { count } from '../../labels.ts'
import { PAGE_SIZES, type Paging } from '../../paging.ts'

interface TablePaginationProps {
  /** All rows of the list, on every page. */
  total: number
  paging: Paging
}

const CONTROL_LABELS: Record<string, string> = {
  previous: 'Previous page',
  next: 'Next page',
  first: 'First page',
  last: 'Last page',
}

/** Says "x to y of N", offers the page length, and the pages. */
export function TablePagination({ total, paging }: TablePaginationProps) {
  // A phone has room for the current page and its ends, not its neighbours.
  const narrow = useMediaQuery('(max-width: 48em)', false)
  if (total === 0) {
    return null
  }
  const pages = Math.ceil(total / paging.size)
  const first = Math.min(paging.offset + 1, total)
  const last = Math.min(paging.offset + paging.size, total)
  return (
    <Group justify="space-between" gap="sm" mt="md">
      <Group gap="xs">
        <Text size="sm" c="dimmed">
          {count(first)} to {count(last)} of {count(total)}
        </Text>
        <Select
          aria-label="Rows per page"
          size="xs"
          w="5rem"
          allowDeselect={false}
          data={PAGE_SIZES.map(String)}
          value={String(paging.size)}
          onChange={(value) => paging.setSize(Number(value))}
        />
      </Group>
      <Pagination
        size="sm"
        total={pages}
        value={Math.min(paging.page, pages)}
        onChange={paging.setPage}
        siblings={narrow ? 0 : 1}
        withEdges={!narrow}
        getControlProps={(control) => ({
          'aria-label': CONTROL_LABELS[control],
        })}
        getItemProps={(page) => ({ 'aria-label': `Page ${page}` })}
      />
    </Group>
  )
}
