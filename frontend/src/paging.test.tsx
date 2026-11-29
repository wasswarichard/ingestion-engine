import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TablePagination } from './components/ui/TablePagination.tsx'
import { positive, usePaging } from './paging.ts'
import { renderWithClient } from './test/support.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('positive', () => {
  it.each([
    ['3', 3],
    ['1', 1],
    ['0', 9],
    ['-2', 9],
    ['2.5', 9],
    ['many', 9],
    ['', 9],
    [null, 9],
  ])('reads %j as %i', (text, expected) => {
    expect(positive(text, 9)).toBe(expected)
  })
})

function List({ total }: { total: number }) {
  const paging = usePaging()
  return (
    <>
      <p>
        page {paging.page}, size {paging.size}, offset {paging.offset}
      </p>
      <TablePagination total={total} paging={paging} />
    </>
  )
}

describe('paging through a list', () => {
  it('starts on the first page of 25 when the address says nothing', () => {
    renderWithClient(<List total={2217} />, '/list')

    expect(screen.getByText('page 1, size 25, offset 0')).toBeDefined()
    expect(screen.getByText('1 to 25 of 2,217')).toBeDefined()
  })

  it('reads the page and its length from the address', () => {
    renderWithClient(<List total={2217} />, '/list?size=10&page=2')

    expect(screen.getByText('page 2, size 10, offset 10')).toBeDefined()
    expect(screen.getByText('11 to 20 of 2,217')).toBeDefined()
  })

  it.each([['7'], ['1000'], ['-5'], ['all']])(
    'falls back to 25 for a length of %s, which is not offered',
    (size) => {
      renderWithClient(<List total={300} />, `/list?size=${size}`)

      expect(screen.getByText('page 1, size 25, offset 0')).toBeDefined()
    },
  )

  it('goes to another page and keeps the rest of the address', () => {
    const page = renderWithClient(<List total={60} />, '/list?role=tax_advisor')

    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))

    expect(page.address()).toBe('/list?role=tax_advisor&page=2')
    expect(screen.getByText('26 to 50 of 60')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('51 to 60 of 60')).toBeDefined()
  })

  it('goes back to the first page when the length changes', () => {
    const page = renderWithClient(<List total={60} />, '/list?page=3')

    fireEvent.click(screen.getByRole('textbox', { name: 'Rows per page' }))
    fireEvent.click(screen.getByRole('option', { name: '10' }))

    expect(page.address()).toBe('/list?page=1&size=10')
    expect(screen.getByText('1 to 10 of 60')).toBeDefined()
  })

  it('labels every control', () => {
    renderWithClient(<List total={2217} />, '/list?page=40')

    for (const name of ['First page', 'Previous page', 'Next page', 'Last page']) {
      expect(screen.getByRole('button', { name })).toBeDefined()
    }
  })

  it('leaves out the jumps to the ends and the neighbours on a narrow screen', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))

    renderWithClient(<List total={2217} />, '/list?page=40')

    expect(screen.queryByRole('button', { name: 'First page' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Page 39' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Page 40' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDefined()
  })

  it('shows nothing under an empty list', () => {
    renderWithClient(<List total={0} />, '/list')

    expect(screen.queryByText(/ of /)).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('stays on the last page when the address names one beyond it', () => {
    renderWithClient(<List total={30} />, '/list?page=9')

    expect(
      screen.getByRole('button', { name: 'Page 2' }).getAttribute('aria-current'),
    ).toBe('page')
  })
})
