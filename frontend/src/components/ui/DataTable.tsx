/**
 * A captioned table that scrolls inside its panel on a narrow screen. The
 * one table of the interface: a screen says what its columns and rows are.
 */
import { Table } from '@mantine/core'
import type { ReactNode } from 'react'

interface DataTableProps {
  caption: string
  columns: string[]
  /** How many leading columns hold text; the rest hold numbers. */
  textColumns?: number
  rows: { key: string; cells: ReactNode[] }[]
  /** A last row for totals, set apart from the others. */
  footer?: ReactNode[]
  /** Below this width the table scrolls inside its panel. */
  minWidth?: string
}

/** Renders rows under column titles, numbers right-aligned. */
export function DataTable({
  caption,
  columns,
  textColumns = 1,
  rows,
  footer,
  minWidth = '24rem',
}: DataTableProps) {
  // The first column names the row and is kept on one line.
  const look = (index: number) =>
    index >= textColumns ? 'number' : index === 0 ? 'nowrap' : undefined
  return (
    <Table.ScrollContainer minWidth={minWidth}>
      <Table>
        <Table.Caption ta="left" fw={600} c="inherit">
          {caption}
        </Table.Caption>
        <Table.Thead>
          <Table.Tr>
            {columns.map((column, index) => (
              <Table.Th key={column} scope="col" className={look(index)}>
                {column}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((row) => (
            <Table.Tr key={row.key}>
              {row.cells.map((cell, index) => (
                <Table.Td key={columns[index]} className={look(index)}>
                  {cell}
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
        {footer !== undefined && (
          <Table.Tfoot>
            <Table.Tr>
              {footer.map((cell, index) => (
                <Table.Th key={columns[index]} className={look(index)}>
                  {cell}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Tfoot>
        )}
      </Table>
    </Table.ScrollContainer>
  )
}
