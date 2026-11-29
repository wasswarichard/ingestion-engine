import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { fakeApi, never, renderWithClient } from '../test/support.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const ID = '11111111-1111-4111-8111-111111111111'

const decision = (change: object = {}) => ({
  id: ID,
  kind: 'expense_account',
  subjectKey: 'expense_account:Schulung + Reise',
  status: 'open',
  subject: { description: 'Schulung + Reise', invoices: 25, netCents: 4000000 },
  proposal: { account: '6300' },
  choice: null,
  decidedBy: null,
  decidedAt: null,
  ...change,
})

const detail = (change: object = {}) => ({
  ...decision(),
  answers: [],
  options: {
    accounts: [
      { number: '6300', name: 'Sonstige Aufwendungen' },
      { number: '6825', name: 'Beratung' },
    ],
  },
  ...change,
})

const effect = (change: object = {}) => ({
  invoicesBooked: 25,
  invoicesReversed: 0,
  paymentsBooked: 22,
  paymentsReversed: 0,
  accounts: [{ account: '6300', name: 'Sonstige Aufwendungen', before: 0, after: 4000000 }],
  ...change,
})

const OPEN = 'GET /decisions?limit=25&offset=0&status=open'
const rows = (caption: string | RegExp) =>
  within(screen.getByRole('table', { name: caption }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent)
const button = (name: string) =>
  screen.getByRole('button', { name }) as HTMLButtonElement

describe('the queue of questions', () => {
  it('shows the open questions with what each is about and what is proposed', async () => {
    fakeApi({
      [OPEN]: [
        200,
        {
          total: 2,
          open: 2,
          items: [
            decision(),
            decision({ id: 'b', kind: 'overpayments', subject: { payments: 16, totalCents: 16000 }, proposal: null }),
          ],
        },
      ],
    })

    renderWithClient(<App />, '/decisions')

    expect(screen.getByRole('status').textContent).toBe('Reading the questions…')
    await screen.findByRole('table', { name: '2 questions' })
    expect(
      screen.getByText('2 questions are open. Nothing that waits for one is booked with a guess.'),
    ).toBeDefined()
    expect(rows('2 questions')).toEqual([
      'Expense account for a supplier descriptionDescription on the invoices: Schulung + Reise; Invoices waiting: 25Account 6300Waiting',
      'OverpaymentsPayments above their invoice: 16; Paid too much in all: 160.00 EURNo proposalWaiting',
    ])
    expect(
      screen.getByRole('link', { name: 'Expense account for a supplier description' }).getAttribute('href'),
    ).toBe(`/decisions/${ID}`)
  })

  it('shows the answered ones, or all, on request, from the first page', async () => {
    const calls = fakeApi({
      'GET /decisions?limit=25&offset=25&status=open': [200, { total: 30, open: 30, items: [decision()] }],
      'GET /decisions?limit=25&offset=0&status=decided': [
        200,
        { total: 1, open: 1, items: [decision({ status: 'decided', choice: { account: '6825' }, decidedBy: 'finance_lead', decidedAt: '2026-11-29T15:45:00.000Z' })] },
      ],
      'GET /decisions?limit=25&offset=0': [200, { total: 0, open: 0, items: [] }],
    })
    const page = renderWithClient(<App />, '/decisions?page=2')
    await screen.findByRole('table', { name: '30 questions' })
    const filter = (name: string) =>
      within(screen.getByRole('radiogroup', { name: 'Which questions' })).getByRole('radio', { name })

    fireEvent.click(filter('Answered'))

    expect(page.address()).toBe('/decisions?status=decided')
    await screen.findByRole('table', { name: '1 question' })
    expect(rows('1 question')[0]).toContain('Account 6825Done')
    expect(screen.getByText('1 question is open. Nothing that waits for one is booked with a guess.')).toBeDefined()

    fireEvent.click(filter('All'))

    expect(await screen.findByText('There is no question here.')).toBeDefined()
    expect(screen.getByText('Every question is answered.')).toBeDefined()
    expect(calls.at(-1)?.path).toBe('/decisions?limit=25&offset=0')
  })

  it('says so when nothing is answered yet', async () => {
    fakeApi({
      'GET /decisions?limit=25&offset=0&status=decided': [200, { total: 0, open: 3, items: [] }],
    })

    renderWithClient(<App />, '/decisions?status=decided')

    expect(await screen.findByText('No question is answered yet.')).toBeDefined()
  })

  it('asks nothing for the tax advisor, and says whose part it is', () => {
    const calls = fakeApi({})

    renderWithClient(<App />, '/decisions?role=tax_advisor')

    expect(screen.getByText(/is the finance lead's\s+part/)).toBeDefined()
    expect(calls).toEqual([])
  })
})

describe('one question', () => {
  const route = `GET /decisions/${ID}`

  it('shows the evidence and the proposal, with the proposal already chosen', async () => {
    fakeApi({ [route]: [200, detail()] })

    renderWithClient(<App />, `/decisions/${ID}`)

    expect(
      await screen.findByRole('heading', { name: 'Expense account for a supplier description' }),
    ).toBeDefined()
    expect(rows('What it is about')).toEqual([
      'Description on the invoicesSchulung + Reise',
      'Invoices waiting25',
      'Their net total40,000.00 EUR',
    ])
    expect(screen.getByText('Account 6300')).toBeDefined()
    expect((screen.getByRole('textbox', { name: 'Account' }) as HTMLInputElement).value).toBe(
      '6300 Sonstige Aufwendungen',
    )
    expect(screen.getByRole('heading', { name: 'Your answer' })).toBeDefined()
    expect(button('See what it would do').disabled).toBe(false)
  })

  it('offers no answer to preview until one is chosen, when nothing is proposed', async () => {
    fakeApi({ [route]: [200, detail({ proposal: null })] })

    renderWithClient(<App />, `/decisions/${ID}`)

    expect(await screen.findByText(/Nothing in the data makes one answer more likely/)).toBeDefined()
    expect(button('See what it would do').disabled).toBe(true)
  })

  it('shows what an answer would do before it is given, and gives it only on request', async () => {
    let answered = false
    const calls = fakeApi({
      [route]: () => [
        200,
        answered
          ? detail({
              status: 'decided',
              choice: { account: '6825' },
              decidedBy: 'finance_lead',
              decidedAt: '2026-11-29T15:45:00.000Z',
              answers: [{ answerNo: 1, choice: { account: '6825' }, decidedBy: 'finance_lead', decidedAt: '2026-11-29T15:45:00.000Z' }],
            })
          : detail(),
      ],
      [`POST /decisions/${ID}/preview`]: [200, effect({ accounts: [{ account: '6825', name: 'Beratung', before: 1000, after: 4001000 }] })],
      [`POST /decisions/${ID}/answer`]: () => {
        answered = true
        return [200, effect()]
      },
    })
    renderWithClient(<App />, `/decisions/${ID}`)
    fireEvent.click(await screen.findByRole('textbox', { name: 'Account' }))
    fireEvent.click(screen.getByRole('option', { name: '6825 Beratung' }))

    fireEvent.click(button('See what it would do'))

    const dialog = within(await screen.findByRole('dialog', { name: 'What this answer does' }))
    expect(dialog.getByText('Account 6825')).toBeDefined()
    expect(dialog.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '25 invoices are booked.',
      '22 payments are booked.',
    ])
    expect(rows('Accounts whose balance changes, in EUR')).toEqual([
      '6825Beratung10.0040,010.0040,000.00',
    ])
    expect(calls.filter((call) => call.method === 'POST')).toEqual([
      { method: 'POST', path: `/decisions/${ID}/preview`, role: 'finance_lead', body: { choice: { account: '6825' } } },
    ])

    fireEvent.click(dialog.getByRole('button', { name: 'Give this answer' }))

    expect(await screen.findByText('Answer recorded')).toBeDefined()
    expect(screen.getByText('25 invoices are booked. 22 payments are booked.')).toBeDefined()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.find((call) => call.path.endsWith('/answer'))).toMatchObject({
      body: { choice: { account: '6825' } },
    })
    expect(await screen.findByText('Answered: Account 6825')).toBeDefined()
    expect(rows('Answers so far; the last one is in force')).toEqual([
      '1Account 6825finance_lead2026-11-29 15:45',
    ])
    expect(screen.getByRole('heading', { name: 'Change the answer' })).toBeDefined()
    expect(screen.getByText('This is the present answer.')).toBeDefined()
    expect(button('See what it would do').disabled).toBe(true)
  })

  it('changes nothing when the preview is cancelled', async () => {
    const calls = fakeApi({
      [route]: [200, detail()],
      [`POST /decisions/${ID}/preview`]: [200, effect({ invoicesBooked: 0, paymentsBooked: 0, accounts: [] })],
    })
    renderWithClient(<App />, `/decisions/${ID}`)
    fireEvent.click(await screen.findByRole('button', { name: 'See what it would do' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('Nothing is booked: the answer is recorded for the reports.')).toBeDefined()
    expect(dialog.queryByRole('table')).toBeNull()

    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.some((call) => call.path.endsWith('/answer'))).toBe(false)
  })

  it('says why an answer cannot be used, with the field at fault', async () => {
    fakeApi({
      [route]: [200, detail()],
      [`POST /decisions/${ID}/preview`]: [
        400,
        { error: { code: 'validation_error', message: 'The answer cannot be used.', details: [{ path: 'choice', message: 'This answer cannot be used: not_an_expense_account.' }] } },
      ],
    })
    renderWithClient(<App />, `/decisions/${ID}`)

    fireEvent.click(await screen.findByRole('button', { name: 'See what it would do' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(
      'This did not workThe answer cannot be used.This answer cannot be used: not_an_expense_account.',
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the preview open and says why when giving the answer fails', async () => {
    fakeApi({
      [route]: [200, detail()],
      [`POST /decisions/${ID}/preview`]: [200, effect()],
      [`POST /decisions/${ID}/answer`]: [409, { error: { code: 'conflict', message: 'This is already the answer.' } }],
    })
    renderWithClient(<App />, `/decisions/${ID}`)
    fireEvent.click(await screen.findByRole('button', { name: 'See what it would do' }))
    const dialog = within(await screen.findByRole('dialog'))

    fireEvent.click(dialog.getByRole('button', { name: 'Give this answer' }))

    expect((await dialog.findByRole('alert')).textContent).toBe(
      'This did not workThis is already the answer.',
    )
    expect(screen.queryByText('Answer recorded')).toBeNull()
  })

  it.each([
    ['one_cent', {}, {}, 'Book the gross as the invoice states it; the net carries the cent', { treatment: 'add_to_net' }],
    ['overpayments', {}, {}, 'Refund it', { treatment: 'refund' }],
    ['reduced_after_payment', {}, {}, 'Keep it as a credit of the partner', { treatment: 'keep_as_credit' }],
    ['partner_merge', { partners: ['K00004', 'K00161'] }, {}, 'One partner; keep K00161', { keep: 'K00161' }],
    ['partner_merge', { partners: ['K00004', 'K00161'] }, {}, 'They are two partners', { keep: null }],
  ])('answers a %s question with a choice of one', async (kind, subject, options, label, choice) => {
    const calls = fakeApi({
      [route]: [200, detail({ kind, subject, options, proposal: null })],
      [`POST /decisions/${ID}/preview`]: never(),
    })
    renderWithClient(<App />, `/decisions/${ID}`)

    fireEvent.click(await screen.findByRole('radio', { name: label }))
    fireEvent.click(button('See what it would do'))

    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ choice }))
  })

  it('shows an answer of two partners as chosen when that is the answer in force', async () => {
    fakeApi({
      [route]: [200, detail({ kind: 'partner_merge', subject: { partners: 'K00004' }, options: {}, proposal: null, status: 'decided', choice: { keep: null }, decidedBy: 'finance_lead', decidedAt: '2026-11-29T15:45:00.000Z' })],
    })

    renderWithClient(<App />, `/decisions/${ID}`)

    expect(
      ((await screen.findByRole('radio', { name: 'They are two partners' })) as HTMLInputElement).checked,
    ).toBe(true)
    // The evidence named no list of partners: only "two partners" is offered.
    expect(within(screen.getByRole('main')).getAllByRole('radio')).toHaveLength(1)
  })

  it('answers a payment with a partner, and a missing country with two letters', async () => {
    const calls = fakeApi({
      [route]: [200, detail({ kind: 'unassigned_payment', subject: { txId: 'TX4' }, proposal: null, options: { partners: [{ partnerNo: 'K00002', name: 'Weber Systeme GmbH' }] } })],
      [`POST /decisions/${ID}/preview`]: never(),
    })
    renderWithClient(<App />, `/decisions/${ID}`)
    fireEvent.click(await screen.findByRole('textbox', { name: 'Partner' }))
    fireEvent.click(screen.getByRole('option', { name: 'K00002 Weber Systeme GmbH' }))
    fireEvent.click(button('See what it would do'))
    await waitFor(() =>
      expect(calls.at(-1)?.body).toEqual({ choice: { partnerNo: 'K00002' } }),
    )
    // Taking the partner out again leaves nothing to preview.
    fireEvent.click(screen.getByRole('textbox', { name: 'Partner' }))
    fireEvent.click(screen.getByRole('option', { name: 'K00002 Weber Systeme GmbH' }))
    expect(
      (screen.getByRole('textbox', { name: 'Partner' }) as HTMLInputElement).value,
    ).toBe('')
    cleanup()

    const again = fakeApi({
      [route]: [200, detail({ kind: 'partner_country', subject: { partnerNo: 'K00018' }, proposal: null, options: {} })],
      [`POST /decisions/${ID}/preview`]: never(),
    })
    renderWithClient(<App />, `/decisions/${ID}`)
    const country = await screen.findByRole('textbox', { name: 'Country' })
    fireEvent.change(country, { target: { value: 'at' } })
    expect((country as HTMLInputElement).value).toBe('AT')
    fireEvent.click(button('See what it would do'))
    await waitFor(() =>
      expect(again.at(-1)?.body).toEqual({ choice: { country: 'AT' } }),
    )

    fireEvent.change(country, { target: { value: '' } })
    expect(button('See what it would do').disabled).toBe(true)
  })

  it('offers nothing to choose from when the answer names no accounts or partners, and says so for a kind it cannot answer', async () => {
    fakeApi({ [route]: [200, detail({ options: {}, proposal: null })] })
    renderWithClient(<App />, `/decisions/${ID}`)
    fireEvent.click(await screen.findByRole('textbox', { name: 'Account' }))
    expect(screen.queryAllByRole('option')).toEqual([])
    cleanup()

    fakeApi({ [route]: [200, detail({ kind: 'unassigned_payment', options: {}, proposal: null })] })
    renderWithClient(<App />, `/decisions/${ID}`)
    fireEvent.click(await screen.findByRole('textbox', { name: 'Partner' }))
    expect(screen.queryAllByRole('option')).toEqual([])
    cleanup()

    fakeApi({ [route]: [200, detail({ kind: 'something_new', options: {}, proposal: null })] })
    renderWithClient(<App />, `/decisions/${ID}`)
    expect(await screen.findByText('This page cannot answer this kind of question.')).toBeDefined()
    expect(screen.getByRole('heading', { name: 'something_new' })).toBeDefined()
  })

  it('clears the answer when the account is taken out again', async () => {
    fakeApi({ [route]: [200, detail()] })
    renderWithClient(<App />, `/decisions/${ID}`)
    const account = await screen.findByRole('textbox', { name: 'Account' })

    fireEvent.click(account)
    fireEvent.click(screen.getByRole('option', { name: '6300 Sonstige Aufwendungen' }))

    expect(button('See what it would do').disabled).toBe(true)
  })

  it('says that there is no such question, and leads back', async () => {
    fakeApi({
      [route]: [404, { error: { code: 'not_found', message: 'There is no such decision.' } }],
    })

    renderWithClient(<App />, `/decisions/${ID}`)

    expect((await screen.findByRole('alert')).textContent).toContain('There is no such decision.')
    expect(screen.getByRole('heading', { name: 'Question' })).toBeDefined()
    expect(screen.getByRole('link', { name: 'Back to the questions' }).getAttribute('href')).toBe('/decisions')
  })
})
