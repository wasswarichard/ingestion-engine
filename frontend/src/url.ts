/**
 * State that belongs in the address: which role is looking, which view is
 * open. Kept in the search parameters, so a link or a reload shows the
 * same thing.
 */
import { useCallback, useSyncExternalStore } from 'react'

const CHANGED = 'searchchange'

function subscribe(notify: () => void): () => void {
  window.addEventListener('popstate', notify)
  window.addEventListener(CHANGED, notify)
  return () => {
    window.removeEventListener('popstate', notify)
    window.removeEventListener(CHANGED, notify)
  }
}

/**
 * Reads one search parameter and gives a function to change it.
 *
 * @returns The parameter's value, or null when the address has none, and
 *   a setter that changes the address without loading the page again.
 */
export function useSearchParam(
  name: string,
): [string | null, (value: string) => void] {
  const value = useSyncExternalStore(subscribe, () =>
    new URLSearchParams(window.location.search).get(name),
  )
  const set = useCallback(
    (next: string) => {
      const params = new URLSearchParams(window.location.search)
      params.set(name, next)
      window.history.pushState(null, '', `?${params.toString()}`)
      window.dispatchEvent(new Event(CHANGED))
    },
    [name],
  )
  return [value, set]
}
