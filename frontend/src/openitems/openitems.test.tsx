import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { fakeApi, renderWithClient } from '../test/support.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const item = (change: object = {}) => ({
  partnerNo: 'K00005',
  partnerName: 'Pruefstand Sued',
  invoiceNo: 'RE-2026-00002',
  dueDate: '2026-05-01',
  daysOverdue: 45,
  bucket: '31_60',
  openCents: 119000,
  ...change,
})

const side = (change: object = {}) => ({
  totalCents: 118000,
  byBucket: { not_due: -1000, '1_30': 0, '31_60': 119000, '61_90': 0, over_90: 0 },
  partners: 2,
  count: 2,
  items: [
    item({ partnerNo: 'K00001', partnerName: 'Pruefstand Sued GmbH', invoiceNo: null, dueDate: null, daysOverdue: null, bucket: 'not_due', openCents: -1000 }),
    item(),
  ],
  ...change,
})

const report = (change: object = {}) => ({
  asOf: '2026-06-15',
  receivables: side(),
  payables: side({ totalCents: 11900, byBucket: { '31_60': 11900 }, partners: 1, count: 1, items: [] }),
  ...change,
})

const FIRST = 'GET /books/open-items?side=receivable&limit=25&offset=0'

const rows = (caption: string | RegExp) =>
  within(screen.getByRole('table', { name: caption }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent)

describe('the open items', () => {
  it('shows the open amounts by age for both sides, with their totals', async () => {
    fakeApi({ [FIRST]: [200, report()] })

    renderWithClient(<App />, '/open-items')

    expect(screen.getByRole('status').textContent).toBe('Reading the open items…')
    await screen.findByRole('table', { name: /Open amounts by age/ })
    expect(rows('Open amounts by age, in EUR, as of 2026-06-15')).toEqual([
      'Not due-10.000.00',
      '1 to 30 days0.000.00',
      '31 to 60 days1,190.00119.00',
      '61 to 90 days0.000.00',
      'Over 90 days0.000.00',
      'Total1,180.00119.00',
    ])
  })

  it('lists the items of one side: a credit without an invoice, and an invoice with its age', async () => {
    fakeApi({ [FIRST]: [200, report()] })

    renderWithClient(<App />, '/open-items')

    await screen.findByRole('table', { name: '2 open items of 2 partners' })
    expect(rows('2 open items of 2 partners')).toEqual([
      'K00001 Pruefstand Sued GmbHWithout an invoiceNot due-10.00',
      'K00005 Pruefstand SuedRE-2026-000022026-05-0131 to 60 days451,190.00',
    ])
    expect(screen.getByRole('link', { name: 'RE-2026-00002' }).getAttribute('href')).toBe(
      '/invoices/RE-2026-00002',
    )
    expect(screen.getByText('1 to 2 of 2')).toBeDefined()
  })

  it('switches to the other side, in the address and from the first page', async () => {
    fakeApi({
      'GET /books/open-items?side=receivable&limit=25&offset=25': [200, report()],
      'GET /books/open-items?side=payable&limit=25&offset=0': [
        200,
        report({
          receivables: side({ items: [] }),
          payables: side({ totalCents: 11900, partners: 1, count: 1, items: [item({ partnerNo: 'L00101', partnerName: 'Lieferant KG', invoiceNo: 'ER-L00101-00001', openCents: 11900 })] }),
        }),
      ],
    })
    const page = renderWithClient(<App />, '/open-items?page=2')
    await screen.findByRole('table', { name: /Open amounts by age/ })

    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Which side' })).getByRole('radio', {
        name: 'We owe them',
      }),
    )

    expect(page.address()).toBe('/open-items?side=payable')
    expect(await screen.findByRole('link', { name: 'ER-L00101-00001' })).toBeDefined()
    expect(screen.getByRole('table', { name: '1 open items of 1 partners' })).toBeDefined()
  })

  it('counts the ages to another day when one is chosen', async () => {
    const calls = fakeApi({
      [FIRST]: [200, report()],
      'GET /books/open-items?side=receivable&limit=25&offset=0&asOf=2026-07-01': [200, report({ asOf: '2026-07-01' })],
    })
    const page = renderWithClient(<App />, '/open-items')
    const day = (await screen.findByLabelText('Ages counted to')) as HTMLInputElement
    expect(day.value).toBe('2026-06-15')

    fireEvent.change(day, { target: { value: '2026-07-01' } })

    expect(page.address()).toBe('/open-items?asOf=2026-07-01')
    expect(
      await screen.findByRole('table', { name: 'Open amounts by age, in EUR, as of 2026-07-01' }),
    ).toBeDefined()
    expect(calls.at(-1)?.path).toContain('asOf=2026-07-01')
  })

  it('goes back to the day of the books when the day is cleared', async () => {
    fakeApi({
      [FIRST]: [200, report()],
      'GET /books/open-items?side=receivable&limit=25&offset=0&asOf=2026-07-01': [200, report({ asOf: '2026-07-01' })],
    })
    const page = renderWithClient(<App />, '/open-items?asOf=2026-07-01')

    fireEvent.change(await screen.findByLabelText('Ages counted to'), {
      target: { value: '' },
    })

    expect(page.address()).toBe('/open-items')
  })

  it('does not send a day that is none', async () => {
    const calls = fakeApi({ [FIRST]: [200, report()] })

    renderWithClient(<App />, '/open-items?asOf=yesterday')

    await screen.findByRole('table', { name: /Open amounts by age/ })
    expect(calls[0].path).toBe('/books/open-items?side=receivable&limit=25&offset=0')
  })

  it('says so when a side has nothing open, and when nothing is open at all', async () => {
    fakeApi({
      [FIRST]: [200, report({ receivables: side({ totalCents: 0, byBucket: {}, partners: 0, count: 0, items: [] }) })],
    })
    renderWithClient(<App />, '/open-items')

    expect(await screen.findByText('Nothing is open on this side.')).toBeDefined()
    // An age group the answer does not name counts as nothing.
    expect(rows(/Open amounts by age/)[0]).toBe('Not due0.000.00')
    cleanup()

    const none = side({ totalCents: 0, byBucket: {}, partners: 0, count: 0, items: [] })
    fakeApi({ [FIRST]: [200, report({ receivables: none, payables: none })] })
    renderWithClient(<App />, '/open-items')

    expect(await screen.findByText('Nothing is open.')).toBeDefined()
  })

  it('asks as the tax advisor when the tax advisor is looking', async () => {
    const calls = fakeApi({ [FIRST]: [200, report()] })

    renderWithClient(<App />, '/open-items?role=tax_advisor')

    await screen.findByRole('table', { name: /Open amounts by age/ })
    expect(calls[0].role).toBe('tax_advisor')
  })
})
