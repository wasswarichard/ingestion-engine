/**
 * Who is at the screen. There is no sign-in in this version: the role is
 * chosen in the interface, kept in the address, and sent with every call.
 * The server decides what each role may do.
 */
import type { Role } from './api/client.ts'
import { useSearchParam } from './url.ts'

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
  const [value, set] = useSearchParam('role')
  return [value === 'tax_advisor' ? 'tax_advisor' : 'finance_lead', set]
}
