import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { fakeApi, load, quality, renderWithClient } from './test/support.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const routes = {
  'GET /loads': [200, [load()]] as [number, unknown],
  'GET /quality': [200, quality()] as [number, unknown],
  'GET /books/trial-balance': [
    200,
    { accounts: [], debitCents: 0, creditCents: 0 },
  ] as [number, unknown],
}

const lookingAs = (name: string) =>
  within(screen.getByRole('radiogroup', { name: 'Looking as' })).getByRole(
    'radio',
    { name },
  ) as HTMLInputElement

const view = (name: string) =>
  within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', {
    name,
  })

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
    expect(view('Overview').getAttribute('aria-current')).toBe('page')
  })

  it('keeps who is looking in the address, and asks nothing the tax advisor may not see', () => {
    const calls = fakeApi(routes)

    renderWithClient(<App />, '/?role=tax_advisor')

    expect(lookingAs('Tax advisor').checked).toBe(true)
    expect(screen.getByText(/As tax advisor you read the/)).toBeDefined()
    expect(calls).toEqual([])
  })

  it('changes the address when the role is changed, keeping what else is in it', async () => {
    fakeApi(routes)
    const page = renderWithClient(<App />, '/?size=10')
    await screen.findByText('First export')

    fireEvent.click(lookingAs('Tax advisor'))

    expect(page.address()).toBe('/?size=10&role=tax_advisor')
    expect(screen.queryByText('First export')).toBeNull()
  })

  it('takes a role it does not know for the finance lead', async () => {
    const calls = fakeApi(routes)

    renderWithClient(<App />, '/?role=administrator')

    await screen.findByText('First export')
    expect(calls[0].role).toBe('finance_lead')
  })

  it('goes from view to view, carrying who is looking', async () => {
    const calls = fakeApi(routes)
    const page = renderWithClient(<App />, '/?role=tax_advisor')

    expect(view('Books').getAttribute('href')).toBe('/books?role=tax_advisor')
    fireEvent.click(view('Books'))

    expect(page.address()).toBe('/books?role=tax_advisor')
    expect(await screen.findByText('There are no books yet.')).toBeDefined()
    expect(calls.at(-1)).toMatchObject({
      path: '/books/trial-balance',
      role: 'tax_advisor',
    })
    expect(view('Books').getAttribute('aria-current')).toBe('page')
    expect(view('Overview').getAttribute('aria-current')).toBeNull()
  })

  it('keeps the address plain for the finance lead', () => {
    fakeApi(routes)

    renderWithClient(<App />, '/books')

    expect(view('Open items').getAttribute('href')).toBe('/open-items')
  })

  it('marks Books as the view of an invoice, which is reached from it', () => {
    fakeApi({ ...routes, 'GET /lineage/invoices/RE-1': [404, { error: { code: 'not_found', message: 'There is no invoice of that number.' } }] })

    renderWithClient(<App />, '/invoices/RE-1')

    expect(view('Books').getAttribute('aria-current')).toBe('page')
  })

  it('says so for an address that is no view', () => {
    fakeApi(routes)

    renderWithClient(<App />, '/somewhere-else')

    expect(screen.getByText('There is no such page.')).toBeDefined()
  })
})
