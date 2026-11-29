import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fakeApi,
  load,
  never,
  quality,
  renderWithClient,
} from '../test/support.tsx'
import { POLL_MS } from '../queries/loads.options.ts'
import { Overview } from './Overview.tsx'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const show = () => renderWithClient(<Overview role="finance_lead" />)
const empty = quality({ files: [] })
const panel = (title: string) =>
  within(screen.getByRole('region', { name: title }))

describe('the loads', () => {
  it('says that it is reading while nothing has arrived', () => {
    fakeApi({ 'GET /loads': never(), 'GET /quality': never() })

    show()

    expect(panel('Loads').getByRole('status').textContent).toBe(
      'Reading the loads…',
    )
  })

  it('shows the reason and a Retry when the loads cannot be read', async () => {
    let answers = 0
    fakeApi({
      'GET /loads': () =>
        ++answers === 1
          ? [503, { error: { code: 'unavailable', message: 'The export folder cannot be read.' } }]
          : [200, [load()]],
      'GET /quality': [200, empty],
    })
    show()

    const alert = await panel('Loads').findByRole('alert')
    expect(alert.textContent).toContain('This could not be loaded')
    expect(alert.textContent).toContain('The export folder cannot be read.')
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))

    expect(await panel('Loads').findByText('First export')).toBeDefined()
  })

  it('says so when the export folder holds nothing', async () => {
    fakeApi({ 'GET /loads': [200, []], 'GET /quality': [200, empty] })

    show()

    expect(
      await panel('Loads').findByText('The export folder holds no files to load.'),
    ).toBeDefined()
  })

  it('shows each export with its stages, their status and what they counted', async () => {
    fakeApi({
      'GET /loads': [
        200,
        [load(), load({ batch: 'delta-2026-10-31', status: 'not_started', stages: [] })],
      ],
      'GET /quality': [200, quality()],
    })

    show()

    const [first, second] = await panel('Loads').findAllByRole('article')
    expect(within(first).getByRole('heading').textContent).toBe('First export')
    expect(
      within(
        within(first).getByRole('list', { name: 'Stages of first export' }),
      )
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual([
      'Read the filesDone5 files, 3,514 rows',
      'Book the invoicesDone1,530 booked, 160 waiting',
    ])
    expect(first.textContent).toContain('Read the files')
    expect(first.textContent).toContain('5 files, 3,514 rows')
    expect(first.textContent).toContain('1,530 booked, 160 waiting')
    // The word carries the status, not only a colour.
    expect(within(first).getAllByText(/Done/).length).toBe(3)
    expect(within(first).queryByRole('button')).toBeNull()
    expect(within(second).getByRole('heading').textContent).toBe(
      'Export of 2026-10-31',
    )
    expect(second.textContent).toContain('Not started')
    expect(
      (within(second).getByRole('button', { name: 'Start the load' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false)
  })

  it('does not offer a later export before the earlier one is loaded', async () => {
    fakeApi({
      'GET /loads': [
        200,
        [
          load({ status: 'not_started', stages: [] }),
          load({ batch: 'delta-2026-10-31', status: 'not_started', stages: [] }),
        ],
      ],
      'GET /quality': [200, empty],
    })

    show()

    const buttons = (await panel('Loads').findAllByRole('button', {
      name: 'Start the load',
    })) as HTMLButtonElement[]
    expect(buttons.map((button) => button.disabled)).toEqual([false, true])
    expect(panel('Loads').getByText('Load first export first.')).toBeDefined()
  })

  it('starts a load, shows it queued, and watches it until it is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let state = load({ status: 'not_started', stages: [] })
    let qualityAsked = 0
    const calls = fakeApi({
      'GET /loads': () => [200, [state]],
      'POST /loads': () => {
        state = load({ status: 'not_started', queued: true, stages: [] })
        return [202, { batch: 'base', queued: true }]
      },
      'GET /quality': () => {
        qualityAsked += 1
        return [200, state.status === 'done' ? quality() : empty]
      },
    })
    show()

    fireEvent.click(
      await panel('Loads').findByRole('button', { name: 'Start the load' }),
    )

    expect(await panel('Loads').findByText(/Queued/)).toBeDefined()
    expect(calls.find((call) => call.method === 'POST')).toMatchObject({
      path: '/loads',
      role: 'finance_lead',
      body: { batch: 'base' },
    })
    expect(panel('Loads').queryByRole('button')).toBeNull()

    state = load({ status: 'running', queued: true, stages: [load().stages[0]] })
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))
    expect(await panel('Loads').findByText(/Running/)).toBeDefined()

    state = load()
    const askedBefore = qualityAsked
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS))

    // The other panel is asked again once the load has moved on: it showed
    // the numbers of before the load otherwise.
    await waitFor(() => expect(qualityAsked).toBeGreaterThan(askedBefore))
    expect(
      await panel('How good is the result?').findByText('1,530 of 1,690'),
    ).toBeDefined()

    const loadsAsked = calls.filter((call) => call.path === '/loads').length
    await act(() => vi.advanceTimersByTimeAsync(3 * POLL_MS))
    // Nothing is in progress any more, so it stops asking.
    expect(calls.filter((call) => call.path === '/loads').length).toBe(loadsAsked)
  })

  it('shows why a load failed and offers to try again', async () => {
    fakeApi({
      'GET /loads': [
        200,
        [
          load({
            status: 'failed',
            error: 'invoices.csv lacks the columns Brutto.',
            stages: [
              { stage: 'land', status: 'failed', counts: {}, error: 'invoices.csv lacks the columns Brutto.' },
            ],
          }),
        ],
      ],
      'POST /loads': [202, { batch: 'base', queued: true }],
      'GET /quality': [200, empty],
    })
    show()

    const alert = await panel('Loads').findByRole('alert')

    expect(alert.textContent).toBe(
      'This load failedinvoices.csv lacks the columns Brutto.',
    )
    expect(panel('Loads').getByRole('button', { name: 'Try again' })).toBeDefined()
  })

  it('does not call a load failed while it is being tried again', async () => {
    fakeApi({
      'GET /loads': [
        200,
        [load({ status: 'failed', queued: true, error: 'An unexpected error.' })],
      ],
      'GET /quality': [200, empty],
    })

    show()

    expect(await panel('Loads').findByText(/Queued/)).toBeDefined()
    expect(panel('Loads').queryByRole('alert')).toBeNull()
    expect(panel('Loads').queryByRole('button')).toBeNull()
  })

  it('says why when a load cannot be started', async () => {
    fakeApi({
      'GET /loads': [200, [load({ status: 'not_started', stages: [] })]],
      'POST /loads': [
        409,
        { error: { code: 'conflict', message: 'This batch is already loaded.' } },
      ],
      'GET /quality': [200, empty],
    })
    show()

    fireEvent.click(
      await panel('Loads').findByRole('button', { name: 'Start the load' }),
    )

    expect((await panel('Loads').findByRole('alert')).textContent).toBe(
      'The load could not be startedThis batch is already loaded.',
    )
  })
})

describe('how good the result is', () => {
  const title = 'How good is the result?'

  it('says that it is counting, then that nothing is loaded yet', async () => {
    fakeApi({ 'GET /loads': [200, []], 'GET /quality': [200, empty] })

    show()

    expect(panel(title).getByRole('status').textContent).toBe(
      'Counting what was loaded…',
    )
    expect(await panel(title).findByText('Nothing has been loaded yet.')).toBeDefined()
    expect(panel(title).getByText('Start the first load above.')).toBeDefined()
  })

  it('shows what is booked, what waits and how many questions are open', async () => {
    fakeApi({ 'GET /loads': [200, [load()]], 'GET /quality': [200, quality()] })

    show()

    const result = panel(title)
    expect(await result.findByText('1,530 of 1,690')).toBeDefined()
    expect(result.getByText('1,155 of 1,362')).toBeDefined()
    expect(result.getByText('6,761 of 6,761')).toBeDefined()
    // Five and one open.
    expect(result.getByText('Questions for you').nextElementSibling?.textContent).toBe('6')
    const rows = (caption: string) =>
      within(result.getByRole('table', { name: caption }))
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.textContent)
    expect(rows('What was loaded')).toEqual([
      'First exportinvoices.csv1,7321,702300',
    ])
    expect(rows('Invoices that wait')).toEqual([
      'No expense account for the description136',
    ])
    expect(rows('Bank transactions that wait')).toEqual(['Names no invoice33'])
    expect(rows('Questions only you can answer')).toEqual([
      'Expense account for a supplier description50',
      'The cent between net, VAT and gross12',
    ])
    expect(
      rows(
        'What the system noticed about rows (a warning does not stop a row from loading)',
      ),
    ).toEqual(['Paid more than was owedwarning16'])
  })

  it('leaves out the tables that would be empty', async () => {
    fakeApi({
      'GET /loads': [200, [load()]],
      'GET /quality': [
        200,
        quality({
          findings: [],
          decisions: [],
          invoices: { invoices: 3, booked: 3, waiting: [] },
          bank: { transactions: 1, booked: 1, waiting: [] },
        }),
      ],
    })

    show()

    const result = panel(title)
    await result.findByText('3 of 3')
    expect(result.getAllByRole('table').length).toBe(1)
    expect(result.getByText('Questions for you').nextElementSibling?.textContent).toBe('0')
  })

  it('shows a fixed sentence and a Retry when the count fails', async () => {
    fakeApi({
      'GET /loads': [200, [load()]],
      'GET /quality': [500, { error: { code: 'internal_error', message: 'Something went wrong on our side.' } }],
    })

    show()

    const alert = await panel(title).findByRole('alert')
    expect(alert.textContent).toContain('Something went wrong on our side.')
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeDefined()
  })
})
