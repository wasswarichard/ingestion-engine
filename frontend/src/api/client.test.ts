import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeApi } from '../test/support.tsx'
import { z } from 'zod'
import {
  ApiFailure,
  callApi,
  failureDetails,
  failureMessage,
} from './client.ts'

const anything = z.unknown()

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('callApi', () => {
  it('asks its own origin under /api and says who is asking', async () => {
    const calls = fakeApi({ 'GET /loads': [200, [{ batch: 'base' }]] })

    const answer = await callApi('/loads', 'tax_advisor', { schema: anything })

    expect(answer).toEqual([{ batch: 'base' }])
    expect(calls).toEqual([
      { method: 'GET', path: '/loads', role: 'tax_advisor', body: undefined },
    ])
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/loads')
  })

  it('sends a body as JSON with a POST', async () => {
    const calls = fakeApi({ 'POST /loads': [202, { queued: true }] })

    await callApi('/loads', 'finance_lead', {
      schema: anything,
      body: { batch: 'base' },
    })

    expect(calls[0]).toMatchObject({ method: 'POST', body: { batch: 'base' } })
    const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit
    expect(new Headers(init.headers).get('content-type')).toBe(
      'application/json',
    )
  })

  it("passes on the API's own code, message and fields for an error", async () => {
    fakeApi({
      'POST /loads': [
        400,
        {
          error: {
            code: 'validation_error',
            message: 'The request is not valid.',
            details: [{ path: 'batch', message: 'Expected base.' }],
          },
        },
      ],
    })

    const failure = await callApi('/loads', 'finance_lead', {
      schema: anything,
      body: {},
    }).catch(
      (error: unknown) => error,
    )

    expect(failure).toBeInstanceOf(ApiFailure)
    expect(failure).toMatchObject({
      code: 'validation_error',
      message: 'The request is not valid.',
      details: [{ path: 'batch', message: 'Expected base.' }],
    })
  })

  it('copes with an error answer that is not in the shape of the API', async () => {
    fakeApi({ 'GET /loads': [502, { something: 'else' }] })

    await expect(callApi('/loads', 'finance_lead', { schema: anything })).rejects.toMatchObject({
      code: 'internal_error',
      details: [],
    })
  })

  it('says the system cannot be reached when no answer comes', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))

    await expect(callApi('/loads', 'finance_lead', { schema: anything })).rejects.toMatchObject({
      code: 'unreachable',
      message:
        'The system cannot be reached. Nothing was changed; please try again.',
    })
  })

  it('says the same when the answer is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('<html>Bad gateway</html>'))),
    )

    await expect(callApi('/loads', 'finance_lead', { schema: anything })).rejects.toMatchObject({
      code: 'unreachable',
    })
  })
})

describe('an answer checked against what the page relies on', () => {
  const schema = z.object({ batch: z.string(), queued: z.boolean() })

  it('is returned as the schema describes it, without what the page does not use', async () => {
    fakeApi({ 'GET /loads': [200, { batch: 'base', queued: true, extra: 1 }] })

    expect(await callApi('/loads', 'finance_lead', { schema })).toEqual({
      batch: 'base',
      queued: true,
    })
  })

  it('is refused when a field is missing or of another type', async () => {
    fakeApi({ 'GET /loads': [200, { batch: 'base', queued: 'yes' }] })

    await expect(
      callApi('/loads', 'finance_lead', { schema }),
    ).rejects.toMatchObject({
      code: 'not_understood',
      message:
        'The system answered in a way this page does not understand. Nothing was changed; reload the page.',
    })
  })
})

describe('failureDetails', () => {
  it('gives the fields the API found wrong, and none for anything else', () => {
    const details = [{ path: 'choice', message: 'Not an account.' }]

    expect(failureDetails(new ApiFailure('validation_error', 'x', details))).toEqual(details)
    expect(failureDetails(new ApiFailure('conflict', 'x'))).toEqual([])
    expect(failureDetails(new TypeError('x'))).toEqual([])
  })
})

describe('failureMessage', () => {
  it("shows an API failure's own message", () => {
    expect(failureMessage(new ApiFailure('conflict', 'Already loaded.'))).toBe(
      'Already loaded.',
    )
  })

  it('shows a fixed sentence for anything else, not its text', () => {
    expect(failureMessage(new TypeError('SECRET'))).toBe(
      'Something went wrong. Nothing was changed; please try again.',
    )
  })
})
