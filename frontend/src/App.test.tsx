import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'

// A fresh client per test: no cached answer from another test.
function renderApp() {
  const queryClient = new QueryClient()
  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  )
}

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status })
}

const healthy = { status: 'ok', service: 'ingestion-engine' }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('App', () => {
  it('says that it is checking while the API has not answered', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))

    renderApp()

    expect(screen.getByText('Checking the API…')).toBeDefined()
  })

  it('asks the API on its own origin and reports that it runs', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(answer(200, healthy)))
    vi.stubGlobal('fetch', fetchMock)

    renderApp()

    expect(await screen.findByText(/The API is running/)).toBeDefined()
    expect(fetchMock).toHaveBeenCalledWith('/api/health')
  })

  it('shows an error with Retry when the API answers with a failure', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(answer(500, {}))))

    renderApp()

    expect(await screen.findByRole('alert')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined()
    expect(screen.queryByText(/The API is running/)).toBeNull()
  })

  it('asks again on Retry and recovers', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(answer(200, healthy))
    vi.stubGlobal('fetch', fetchMock)

    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await screen.findByText(/The API is running/)).toBeDefined()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
