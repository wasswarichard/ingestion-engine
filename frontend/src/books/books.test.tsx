import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { fakeApi, never, renderWithClient } from '../test/support.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Two invoices of 1,190.00 and one payment of 1,200.00.
const balance = {
  accounts: [
    { number: '1200', name: 'Forderungen', debitCents: 238000, creditCents: 120000, balanceCents: 118000 },
    { number: '4400', name: 'Erlöse 19', debitCents: 0, creditCents: 200000, balanceCents: -200000 },
  ],
  debitCents: 369900,
  creditCents: 369900,
}

const line = (change: object = {}) => ({
  entryDate: '2026-03-17',
  rule: 'OUT-19',
  debitCents: 119000,
  creditCents: 0,
  subject: 'RE-2026-00001',
  subjectKind: 'invoice',
  source: { file: 'invoices.csv', line: 2 },
  ...change,
})

const rows = (caption: string | RegExp) =>
  within(screen.getByRole('table', { name: caption }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent)

describe('the books', () => {
  it('says that it is reading, then shows every account with its totals', async () => {
    fakeApi({ 'GET /books/trial-balance': [200, balance] })

    renderWithClient(<App />, '/books')

    expect(screen.getByRole('status').textContent).toBe('Reading the books…')
    expect(await screen.findByRole('table', { name: 'Trial balance' })).toBeDefined()
    expect(rows('Trial balance')).toEqual([
      '1200Forderungen2,380.001,200.001,180.00',
      '4400Erlöse 190.002,000.00-2,000.00',
      'Total3,699.003,699.000.00',
    ])
  })

  it('says so when there are no books yet', async () => {
    fakeApi({
      'GET /books/trial-balance': [200, { accounts: [], debitCents: 0, creditCents: 0 }],
    })

    renderWithClient(<App />, '/books')

    expect(await screen.findByText('There are no books yet.')).toBeDefined()
  })

  it('shows the reason and a Retry when the books cannot be read', async () => {
    fakeApi({
      'GET /books/trial-balance': [500, { error: { code: 'internal_error', message: 'Something went wrong on our side.' } }],
    })

    renderWithClient(<App />, '/books')

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Something went wrong on our side.')
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeDefined()
  })

  it('leads from an account to its lines, as the same person', async () => {
    fakeApi({
      'GET /books/trial-balance': [200, balance],
      'GET /lineage/accounts/1200?limit=25&offset=0': [200, { account: '1200', total: 1, lines: [line()] }],
    })
    const page = renderWithClient(<App />, '/books?role=tax_advisor')

    fireEvent.click(await screen.findByRole('link', { name: '1200' }))

    expect(page.address()).toBe('/books/accounts/1200?role=tax_advisor')
    expect(
      await screen.findByRole('heading', { name: 'Account 1200 Forderungen' }),
    ).toBeDefined()
  })

  it('goes straight to an invoice by its number', async () => {
    fakeApi({ 'GET /books/trial-balance': [200, balance], 'GET /lineage/invoices/RE-2026-00001': never() })
    const page = renderWithClient(<App />, '/books')
    const show = (await screen.findByRole('button', { name: 'Show' })) as HTMLButtonElement
    expect(show.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('Follow one invoice'), {
      target: { value: '  RE-2026-00001 ' },
    })
    fireEvent.click(show)

    expect(page.address()).toBe('/invoices/RE-2026-00001')
  })
})

describe('the lines of an account', () => {
  const trace = {
    account: '1200',
    total: 60,
    lines: [
      line(),
      line({
        entryDate: '2026-04-01',
        rule: 'PAY-OVER',
        debitCents: 0,
        creditCents: 119000,
        subject: 'TX1',
        subjectKind: 'bank_transaction',
        source: { file: 'bank_transactions.json', line: 3 },
      }),
    ],
  }

  it('shows each line with what caused it and the file and line it was read from', async () => {
    const calls = fakeApi({
      'GET /books/trial-balance': [200, balance],
      'GET /lineage/accounts/1200?limit=25&offset=0': [200, trace],
    })

    renderWithClient(<App />, '/books/accounts/1200')

    expect(await screen.findByText('Balance 1,180.00 EUR, from the lines below.')).toBeDefined()
    expect(rows(/Lines, each with what caused it/)).toEqual([
      '2026-03-17RE-2026-00001OUT-19invoices.csv:21,190.00',
      '2026-04-01Bank transaction TX1PAY-OVERbank_transactions.json:31,190.00',
    ])
    expect(screen.getByText('1 to 25 of 60')).toBeDefined()
    expect(screen.getByRole('link', { name: 'RE-2026-00001' }).getAttribute('href')).toBe(
      '/invoices/RE-2026-00001',
    )
    expect(calls.every((call) => call.role === 'finance_lead')).toBe(true)
  })

  it('asks the server for the page the address names', async () => {
    const calls = fakeApi({
      'GET /books/trial-balance': [200, balance],
      'GET /lineage/accounts/1200?limit=10&offset=20': [200, trace],
      'GET /lineage/accounts/1200?limit=10&offset=30': [200, { ...trace, lines: [line({ subject: 'RE-2026-00009' })] }],
    })
    const page = renderWithClient(<App />, '/books/accounts/1200?size=10&page=3')
    expect(await screen.findByText('21 to 30 of 60')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Page 4' }))

    expect(page.address()).toBe('/books/accounts/1200?size=10&page=4')
    expect(await screen.findByRole('link', { name: 'RE-2026-00009' })).toBeDefined()
    expect(calls.map((call) => call.path)).toContain(
      '/lineage/accounts/1200?limit=10&offset=30',
    )
  })

  it('says so when nothing is booked on the account, and leads back', async () => {
    fakeApi({
      'GET /books/trial-balance': [200, balance],
      'GET /lineage/accounts/4400?limit=25&offset=0': [200, { account: '4400', total: 0, lines: [] }],
    })

    renderWithClient(<App />, '/books/accounts/4400')

    expect(await screen.findByText('Nothing is booked on this account.')).toBeDefined()
    expect(screen.getByRole('link', { name: 'Back to the books' }).getAttribute('href')).toBe(
      '/books',
    )
  })

  it('shows the lines of an account even when the books themselves cannot be read', async () => {
    fakeApi({
      'GET /books/trial-balance': [503, { error: { code: 'unavailable', message: 'Not ready.' } }],
      'GET /lineage/accounts/1200?limit=25&offset=0': [200, trace],
    })

    renderWithClient(<App />, '/books/accounts/1200')

    expect(await screen.findByRole('heading', { name: 'Account 1200' })).toBeDefined()
    expect(await screen.findByText('1 to 25 of 60')).toBeDefined()
    expect(screen.queryByText(/Balance/)).toBeNull()
  })

  it('says that the chart has no such account', async () => {
    fakeApi({
      'GET /books/trial-balance': [200, balance],
      'GET /lineage/accounts/9999?limit=25&offset=0': [404, { error: { code: 'not_found', message: 'The chart has no such account.' } }],
    })

    renderWithClient(<App />, '/books/accounts/9999')

    expect((await screen.findByRole('alert')).textContent).toContain(
      'The chart has no such account.',
    )
  })
})
