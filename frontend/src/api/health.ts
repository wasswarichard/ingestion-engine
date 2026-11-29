export interface Health {
  status: 'ok'
  service: 'ingestion-engine'
}

// Same origin on purpose: the browser only ever talks to the host that
// served the page. In development Vite forwards /api to the backend
// (vite.config.ts); in the Docker image the backend serves this app itself.
export async function fetchHealth(): Promise<Health> {
  const response = await fetch('/api/health')
  if (!response.ok) {
    throw new Error(`The API answered with status ${response.status}`)
  }
  return (await response.json()) as Health
}
