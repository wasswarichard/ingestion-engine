/**
 * The health call of the API layer of the interface: the one place that
 * knows the address and the shape of `GET /api/health`.
 */
/** What the API answers when it is running. */
export interface Health {
  status: 'ok'
  service: 'ingestion-engine'
}

/**
 * Asks the API whether it is running. The address is same-origin on
 * purpose: the browser only ever talks to the host that served the page.
 *
 * @throws Error when the API answers with a status outside 200 to 299, or
 * when the request itself fails.
 */
export async function fetchHealth(): Promise<Health> {
  const response = await fetch('/api/health')
  if (!response.ok) {
    throw new Error(`The API answered with status ${response.status}`)
  }
  return (await response.json()) as Health
}
