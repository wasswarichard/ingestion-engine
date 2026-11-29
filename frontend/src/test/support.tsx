/**
 * What the screen tests share: a fake API at the `fetch` boundary, and a
 * render with a fresh query client so no test sees another's answers.
 */
import { MantineProvider } from '@mantine/core'
import { Notifications } from '@mantine/notifications'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import type { Load } from '../schemas/loads.ts'
import type { Quality } from '../schemas/quality.ts'
import { theme } from '../theme.ts'
import { AddressProbe } from './AddressProbe.tsx'

/** One recorded call to the fake API. */
export interface Call {
  method: string
  path: string
  role: string | null
  body: unknown
}

type Answer = [status: number, body: unknown] | Promise<never>
type Route = Answer | ((call: Call) => Answer)

/**
 * Replaces `fetch` with a fake API.
 *
 * @param routes What each call answers, by "METHOD /path". A function is
 *   asked each time, so an answer can change between calls.
 * @returns The calls made so far.
 */
export function fakeApi(routes: Record<string, Route>): Call[] {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const call: Call = {
        method: init.method ?? 'GET',
        path: url.replace(/^\/api/, ''),
        role: new Headers(init.headers).get('x-role'),
        body: init.body === undefined ? undefined : JSON.parse(init.body as string),
      }
      calls.push(call)
      const route = routes[`${call.method} ${call.path}`]
      if (route === undefined) {
        throw new Error(`the test has no answer for ${call.method} ${call.path}`)
      }
      const answer = typeof route === 'function' ? route(call) : route
      if (answer instanceof Promise) {
        return answer
      }
      return Promise.resolve(
        new Response(JSON.stringify(answer[1]), { status: answer[0] }),
      )
    }),
  )
  return calls
}

/** An answer that never arrives. */
export const never = () => new Promise<never>(() => {})

/** What a rendered screen lets a test look at besides the page. */
export interface Rendered {
  /** The address the screen is at now: path and search. */
  address: () => string
}

/**
 * Renders inside the theme and a router, with a fresh query client.
 *
 * @param at The address the screen starts at.
 */
export function renderWithClient(ui: ReactNode, at = '/'): Rendered {
  const queryClient = new QueryClient()
  let address = at
  render(
    // env="test": no transitions and no portals, so a dialog is in the page
    // as soon as it opens.
    <MantineProvider theme={theme} env="test">
      <Notifications />
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[at]}>
          <AddressProbe report={(now) => (address = now)} />
          {ui}
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  )
  return { address: () => address }
}

/** A load, done unless said otherwise. */
export function load(change: Partial<Load> = {}): Load {
  return {
    batch: 'base',
    status: 'done',
    queued: false,
    error: null,
    stages: [
      { stage: 'land', status: 'done', counts: { files: 5, rows: 3514 }, error: null },
      { stage: 'post', status: 'done', counts: { posted: 1530, held: 160 }, error: null },
    ],
    ...change,
  }
}

/** A quality summary of a loaded export. */
export function quality(change: Partial<Quality> = {}): Quality {
  return {
    files: [
      { batch: 'base', name: 'invoices.csv', rows: 1732, loaded: 1702, duplicates: 30, rejected: 0 },
    ],
    findings: [{ severity: 'warning', code: 'overpayment', count: 16 }],
    invoices: {
      invoices: 1690,
      booked: 1530,
      waiting: [{ name: 'no_account_mapping', count: 136 }],
    },
    bank: {
      transactions: 1362,
      booked: 1155,
      waiting: [{ name: 'no_invoice_reference', count: 33 }],
    },
    decisions: [
      { kind: 'expense_account', open: 5, decided: 0 },
      { kind: 'one_cent', open: 1, decided: 2 },
    ],
    lineage: { lines: 6761, traced: 6761 },
    ...change,
  }
}
