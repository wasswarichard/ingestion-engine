import { describe, expect, it } from 'vitest'
import { queryKeys } from './queryKeys.ts'

describe('queryKeys', () => {
  it('starts every key of an area with that area, so one invalidation reaches all', () => {
    expect(queryKeys.loads.list('finance_lead')).toEqual([
      'loads',
      'finance_lead',
    ])
    expect(queryKeys.loads.list('tax_advisor').slice(0, 1)).toEqual([
      ...queryKeys.loads.all,
    ])
    expect(queryKeys.quality.summary('finance_lead')).toEqual([
      'quality',
      'finance_lead',
    ])
    expect(queryKeys.quality.summary('tax_advisor').slice(0, 1)).toEqual([
      ...queryKeys.quality.all,
    ])
  })

  it('keeps the two roles apart: what one may see is never shown to the other', () => {
    expect(queryKeys.loads.list('finance_lead')).not.toEqual(
      queryKeys.loads.list('tax_advisor'),
    )
  })
})
