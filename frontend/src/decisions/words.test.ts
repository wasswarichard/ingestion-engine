import { describe, expect, it } from 'vitest'
import { describeChoice, effectSummary, evidence, moment } from './words.ts'

describe('evidence', () => {
  it.each([
    [
      'expense_account',
      { description: 'Schulung + Reise', invoices: 25, netCents: 4000000 },
      [
        ['Description on the invoices', 'Schulung + Reise'],
        ['Invoices waiting', '25'],
        ['Their net total', '40,000.00 EUR'],
      ],
    ],
    [
      'one_cent',
      { invoices: 24, totalCents: 24 },
      [
        ['Invoices waiting', '24'],
        ['Difference in all', '0.24 EUR'],
      ],
    ],
    [
      'fx_difference_account',
      { payments: 38, stated: [{ currency: 'USD', cents: 47410510 }] },
      [
        ['Payments waiting', '38'],
        ['Stated on the statement', '474,105.10 USD'],
      ],
    ],
    [
      'unassigned_payment',
      {
        txId: 'TX4',
        bookingDate: '2026-04-02',
        amountCents: 65046,
        currency: 'EUR',
        counterpartyName: 'Weber Systeme',
        reference: 'Rechnung',
        reason: 'no_invoice_reference',
        candidates: ['K00002'],
      },
      [
        ['Bank transaction', 'TX4'],
        ['Booked on', '2026-04-02'],
        ['Amount', '650.46 EUR'],
        ['Name on the statement', 'Weber Systeme'],
        ['Reference', 'Rechnung'],
        ['Why it waits', 'It names no invoice'],
        ['Partners the name fits', 'K00002'],
      ],
    ],
    [
      'overpayments',
      { payments: 16, totalCents: 16000 },
      [
        ['Payments above their invoice', '16'],
        ['Paid too much in all', '160.00 EUR'],
      ],
    ],
    [
      'reduced_after_payment',
      { invoiceNo: 'RE-2026-00003', partnerNo: 'K00002', currency: 'USD', overpaidCents: 11900 },
      [
        ['Invoice', 'RE-2026-00003'],
        ['Partner', 'K00002'],
        ['Paid above the new amount', '119.00 USD'],
      ],
    ],
    [
      'partner_merge',
      { partners: ['K00004', 'K00161'] },
      [['Same VAT id and bank account', 'K00004, K00161']],
    ],
    ['partner_country', { partnerNo: 'K00018' }, [['Partner', 'K00018']]],
  ])('says what a %s question is about', (kind, subject, expected) => {
    expect(evidence(kind, subject)).toEqual(expected)
  })

  it('leaves out what the answer did not send, or sent as something else', () => {
    expect(evidence('expense_account', { invoices: '25', netCents: null })).toEqual([])
    expect(evidence('partner_merge', { partners: 'K00004' })).toEqual([])
    expect(evidence('fx_difference_account', { payments: 2 })).toEqual([
      ['Payments waiting', '2'],
    ])
    expect(evidence('fx_difference_account', { stated: [null, { cents: 5 }] })).toEqual([
      ['Stated on the statement', '0.05 '],
    ])
  })

  it('says so when the name fits no partner, shows a reason it does not know as it is, and takes EUR when no currency is named', () => {
    expect(
      evidence('unassigned_payment', { amountCents: -8150, reason: 'something_new', candidates: [] }),
    ).toEqual([
      ['Amount', '-81.50 EUR'],
      ['Why it waits', 'something_new'],
      ['Partners the name fits', 'None'],
    ])
    expect(evidence('reduced_after_payment', { overpaidCents: 100 })).toEqual([
      ['Paid above the new amount', '1.00 EUR'],
    ])
  })

  it('shows nothing for a kind it does not know', () => {
    expect(evidence('something_new', { a: 1 })).toEqual([])
  })
})

describe('describeChoice', () => {
  it.each([
    ['expense_account', { account: '6300' }, 'Account 6300'],
    ['one_cent', { treatment: 'add_to_net' }, 'Book the gross as stated; the net carries the cent'],
    ['overpayments', { treatment: 'refund' }, 'Refund it'],
    ['overpayments', { treatment: 'keep_as_credit' }, 'Keep it as a credit of the partner'],
    ['overpayments', { treatment: 'something_new' }, 'something_new'],
    ['unassigned_payment', { partnerNo: 'K00002' }, 'Partner K00002'],
    ['partner_country', { country: 'DE' }, 'Country DE'],
    ['partner_merge', { keep: 'K00004' }, 'One partner; keep K00004'],
    ['partner_merge', { keep: null }, 'They are two partners'],
    ['something_new', { a: 1 }, '{"a":1}'],
  ])('puts a %s answer %j into words', (kind, choice, expected) => {
    expect(describeChoice(kind, choice)).toBe(expected)
  })

})

describe('effectSummary', () => {
  const none = { invoicesBooked: 0, invoicesReversed: 0, paymentsBooked: 0, paymentsReversed: 0 }

  it('says what is booked, in the order it happens', () => {
    expect(
      effectSummary({ invoicesBooked: 30, invoicesReversed: 30, paymentsBooked: 1, paymentsReversed: 1 }),
    ).toEqual([
      '30 invoice bookings are reversed.',
      '1 payment booking is reversed.',
      '30 invoices are booked.',
      '1 payment is booked.',
    ])
    expect(effectSummary({ ...none, invoicesBooked: 1, invoicesReversed: 1, paymentsBooked: 2, paymentsReversed: 2 })).toEqual([
      '1 invoice booking is reversed.',
      '2 payment bookings are reversed.',
      '1 invoice is booked.',
      '2 payments are booked.',
    ])
  })

  it('says so when nothing is booked', () => {
    expect(effectSummary(none)).toEqual([
      'Nothing is booked: the answer is recorded for the reports.',
    ])
  })
})

describe('moment', () => {
  it('shortens a moment to the day and the minute', () => {
    expect(moment('2026-11-29T15:45:12.345Z')).toBe('2026-11-29 15:45')
  })
})
