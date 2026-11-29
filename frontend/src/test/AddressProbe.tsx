/** Reports the address a screen under test is at, each time it changes. */
import { useLocation } from 'react-router-dom'

/** Renders nothing; tells the test the present path and search. */
export function AddressProbe({ report }: { report: (address: string) => void }) {
  const location = useLocation()
  report(`${location.pathname}${location.search}`)
  return null
}
