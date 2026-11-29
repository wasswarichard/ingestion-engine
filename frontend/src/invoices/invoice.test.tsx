import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { fakeApi, renderWithClient } from '../test/support.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const entry = (change: object = {}) => ({
  entryDate: '2026-03-17',
  rule: 'OUT-19',
  stands: true,
  lines: [
    { account: '1200', side: 'debit', cents: 119000 },
    { account: '4400', side: 'credit', cents: 100000 },
    { account: '3806', side: 'credit', cents: 19000 },
  ],
  ...change,
})

const trace = (change: object = {}) => ({
  invoiceNo: 'RE-2026-00001',
  partnerNo: 'K00001',
  versions: [
    {
      versionNo: 1,
      sourceStatus: 'open',
      currency: 'EUR',
      grossCents: 119000,
      source: { file: 'invoices.csv', line: 2 },
      entries: [entry()],
    },
  ],
  payments: [
    {
      txId: 'TX1',
      bookingDate: '2026-04-01',
      cents: 119000,
      rule: 'M-OVER',
      source: { file: 'bank_transactions.json', line: 3 },
    },
  ],
  waitingFor: [],
  ...change,
})

const rows = (caption: string | RegExp) =>
  within(screen.getByRole('table', { name: caption }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent)

describe('the path of an invoice', () => {
  it('shows where it was read, how it was booked and what paid it', async () => {
    const calls = fakeApi({ 'GET /lineage/invoices/RE-2026-00001': [200, trace()] })

    renderWithClient(<App />, '/invoices/RE-2026-00001?role=tax_advisor')

    expect(screen.getByRole('status').textContent).toBe('Following the invoice…')
    const version = within(await screen.findByRole('article', { name: 'Version 1' }))
    expect(version.getByText('Current')).toBeDefined()
    expect(version.getByText(/1,190.00 EUR gross, marked "open"/).textContent).toContain(
      'Read from invoices.csv:2.',
    )
    expect(rows('Booked on 2026-03-17 by rule OUT-19')).toEqual([
      '12001,190.00',
      '44001,000.00',
      '3806190.00',
    ])
    expect(rows("Payments matched to it, in the invoice's currency")).toEqual([
      '2026-04-01TX1M-OVERbank_transactions.json:31,190.00',
    ])
    expect(screen.getByRole('link', { name: '1200' }).getAttribute('href')).toBe(
      '/books/accounts/1200?role=tax_advisor',
    )
    expect(calls[0].role).toBe('tax_advisor')
  })

  it('shows a replaced version, its reversed booking and the current one', async () => {
    fakeApi({
      'GET /lineage/invoices/RE-2026-00001': [
        200,
        trace({
          versions: [
            { ...trace().versions[0], entries: [entry({ stands: false }), entry({ rule: 'REVERSAL', stands: false })] },
            { versionNo: 2, sourceStatus: 'corrected', currency: 'EUR', grossCents: 107100, source: { file: 'invoices_delta_2026-10-31.csv', line: 2 }, entries: [entry()] },
          ],
        }),
      ],
    })

    renderWithClient(<App />, '/invoices/RE-2026-00001')

    const first = within(await screen.findByRole('article', { name: 'Version 1' }))
    expect(first.getByText('Replaced')).toBeDefined()
    expect(
      first.getByRole('table', { name: 'Booked on 2026-03-17 by rule OUT-19 (no longer stands)' }),
    ).toBeDefined()
    expect(
      first.getByRole('table', { name: 'Booked on 2026-03-17 by rule REVERSAL (no longer stands)' }),
    ).toBeDefined()
    const second = within(screen.getByRole('article', { name: 'Version 2' }))
    expect(second.getByText('Current')).toBeDefined()
    expect(second.getByText(/Read from/).textContent).toContain(
      'invoices_delta_2026-10-31.csv:2',
    )
  })

  it('says why an invoice is not booked, and that nothing paid it', async () => {
    fakeApi({
      'GET /lineage/invoices/ER-1': [
        200,
        trace({
          invoiceNo: 'ER-1',
          versions: [{ ...trace().versions[0], entries: [] }],
          payments: [],
          waitingFor: ['no_account_mapping', 'something_new'],
        }),
      ],
    })

    renderWithClient(<App />, '/invoices/ER-1')

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(
      'The current version is not booked yetNo expense account for the description; something_new',
    )
    expect(screen.getByText('Not booked.')).toBeDefined()
    expect(screen.getByText('No payment is matched to this invoice.')).toBeDefined()
  })

  it('says that there is no invoice of that number', async () => {
    fakeApi({
      'GET /lineage/invoices/RE-9': [404, { error: { code: 'not_found', message: 'There is no invoice of that number.' } }],
    })

    renderWithClient(<App />, '/invoices/RE-9')

    expect((await screen.findByRole('alert')).textContent).toContain(
      'There is no invoice of that number.',
    )
    expect(screen.getByRole('link', { name: 'Back to the books' })).toBeDefined()
  })
})
