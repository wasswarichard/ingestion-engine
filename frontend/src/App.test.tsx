import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { fakeApi, load, quality, renderWithClient } from './test/support.tsx'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const routes = {
  'GET /loads': [200, [load()]] as [number, unknown],
  'GET /quality': [200, quality()] as [number, unknown],
}

const lookingAs = (name: string) =>
  within(screen.getByRole('radiogroup', { name: 'Looking as' })).getByRole(
    'radio',
    { name },
  ) as HTMLInputElement

describe('App', () => {
  it('shows the overview to the finance lead when the address names nobody', async () => {
    const calls = fakeApi(routes)

    renderWithClient(<App />)

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Ingestion engine',
    )
    expect(await screen.findByText('First export')).toBeDefined()
    expect(calls.every((call) => call.role === 'finance_lead')).toBe(true)
    expect(lookingAs('Finance lead').checked).toBe(true)
  })

  it('keeps who is looking in the address, and asks nothing the tax advisor may not see', () => {
    const calls = fakeApi(routes)
    window.history.replaceState(null, '', '/?role=tax_advisor')

    renderWithClient(<App />)

    expect(lookingAs('Tax advisor').checked).toBe(true)
    expect(screen.getByText(/As tax advisor you read the books/)).toBeDefined()
    expect(calls).toEqual([])
  })

  it('changes the address when the role is changed, keeping what else is in it', async () => {
    fakeApi(routes)
    window.history.replaceState(null, '', '/?view=overview')
    renderWithClient(<App />)
    await screen.findByText('First export')

    fireEvent.click(lookingAs('Tax advisor'))

    expect(window.location.search).toBe('?view=overview&role=tax_advisor')
    expect(screen.getByText(/As tax advisor you read the books/)).toBeDefined()
    expect(screen.queryByText('First export')).toBeNull()
  })

  it('follows the browser going back', async () => {
    fakeApi(routes)
    renderWithClient(<App />)
    fireEvent.click(lookingAs('Tax advisor'))

    window.history.replaceState(null, '', '/')
    fireEvent.popState(window)

    expect(await screen.findByText('First export')).toBeDefined()
  })

  it('takes a role it does not know for the finance lead', async () => {
    const calls = fakeApi(routes)
    window.history.replaceState(null, '', '/?role=administrator')

    renderWithClient(<App />)

    await screen.findByText('First export')
    expect(calls[0].role).toBe('finance_lead')
  })
})
