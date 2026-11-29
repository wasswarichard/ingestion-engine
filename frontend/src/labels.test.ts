import { describe, expect, it } from 'vitest'
import {
  batchLabel,
  count,
  decisionLabel,
  findingLabel,
  reasonLabel,
  stageCounts,
  stageLabel,
  statusLabel,
} from './labels.ts'

describe('labels', () => {
  it('puts the names of the system into words', () => {
    expect(stageLabel('resolve')).toBe('Invoices')
    expect(statusLabel('not_started')).toBe('Not started')
    expect(reasonLabel('no_invoice_reference')).toBe('Names no invoice')
    expect(decisionLabel('partner_merge')).toBe('Partner listed twice')
    expect(findingLabel('overpayment')).toBe('Paid more than was owed')
  })

  it.each([stageLabel, statusLabel, reasonLabel, decisionLabel, findingLabel])(
    'shows a name it does not know as it is, and no name every object has',
    (label) => {
      expect(label('something_new')).toBe('something_new')
      expect(label('constructor')).toBe('constructor')
    },
  )

  it('names the exports as the finance lead knows them', () => {
    expect(batchLabel('base')).toBe('First export')
    expect(batchLabel('delta-2026-10-31')).toBe('Export of 2026-10-31')
  })

  it('groups thousands', () => {
    expect(count(1362)).toBe('1,362')
    expect(count(7)).toBe('7')
  })
})

describe('stageCounts', () => {
  it('says what a stage counted, in a fixed order and in words', () => {
    expect(
      stageCounts('post', { held: 160, reversed: 0, posted: 1530, nothing: 0 }),
    ).toBe('1,530 booked, 160 waiting, 0 reversed')
  })

  it('uses the word for one when there is one', () => {
    expect(stageCounts('land', { files: 1, rows: 145 })).toBe('1 file, 145 rows')
    expect(stageCounts('decide', { raised: 1, open: 47 })).toBe(
      '1 new question, 47 open in all',
    )
  })

  it('leaves out what the stage did not report', () => {
    expect(stageCounts('match', { matched: 1125 })).toBe(
      '1,125 matched to invoices',
    )
    expect(stageCounts('land', {})).toBe('')
  })

  it('says nothing for a stage it does not know', () => {
    expect(stageCounts('report', { rows: 3 })).toBe('')
    expect(stageCounts('constructor', { rows: 3 })).toBe('')
  })
})
