/**
 * Who is at the screen. There is no sign-in in this version: the role is
 * chosen in the interface, kept in the address, and sent with every call.
 * The server decides what each role may do.
 */
import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Role } from './api/client.ts'

/** The roles with the name each is shown under. */
export const ROLE_NAMES: Record<Role, string> = {
  finance_lead: 'Finance lead',
  tax_advisor: 'Tax advisor',
}

/**
 * The role in the address, and a function to change it.
 *
 * @returns `finance_lead` unless the address names the tax advisor.
 */
export function useRole(): [Role, (role: Role) => void] {
  const [params, setParams] = useSearchParams()
  const set = useCallback(
    (role: Role) => {
      setParams((current) => {
        const next = new URLSearchParams(current)
        next.set('role', role)
        return next
      })
    },
    [setParams],
  )
  return [
    params.get('role') === 'tax_advisor' ? 'tax_advisor' : 'finance_lead',
    set,
  ]
}

/**
 * The address of another view for the same person: the path, with the
 * role carried over and nothing else of the present address.
 */
export function useViewLink(): (path: string) => string {
  const [role] = useRole()
  return useCallback(
    (path: string) => (role === 'tax_advisor' ? `${path}?role=${role}` : path),
    [role],
  )
}
